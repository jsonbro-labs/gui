# JSONBro as a page at http://localhost:7878, without the window. See "Docker" in the README.
#
#   docker build -t jsonbro .
#   docker run -d --name jsonbro -p 127.0.0.1:7878:7878 -v jsonbro:/data jsonbro

FROM node:24-slim AS ui
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install --frozen-lockfile
COPY ui ui
RUN pnpm build

# The oldest version in Cargo.toml, as in CI.
FROM rust:1.93.1-slim-trixie AS program
WORKDIR /app
COPY Cargo.toml Cargo.lock build.rs ./
COPY src src
COPY --from=ui /app/ui/dist ui/dist
RUN cargo build --release --locked --no-default-features --features web --bin jsonbro-web
# Settings and history. A volume starts out with the owner this folder has.
RUN mkdir /data

# Only what a program needs to run: no shell and no root.
FROM gcr.io/distroless/cc-debian13:nonroot
LABEL org.opencontainers.image.title="JSONBro" \
      org.opencontainers.image.description="Format, picture and compare JSON in the browser, even when it is broken" \
      org.opencontainers.image.source="https://github.com/jsonbro-labs/gui" \
      org.opencontainers.image.licenses="MIT"
COPY --from=program /app/target/release/jsonbro-web /usr/local/bin/jsonbro-web
COPY --from=program --chown=nonroot:nonroot /data /data
ENV XDG_CONFIG_HOME=/data/config XDG_STATE_HOME=/data/state
VOLUME /data
EXPOSE 7878
# In here every address is the container's own. `docker run -p` says who gets to it.
ENTRYPOINT ["jsonbro-web", "--listen", "0.0.0.0", "--port", "7878", "--no-key"]
