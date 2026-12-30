FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    unzip \
    xz-utils \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV DENO_INSTALL="/root/.deno"
ENV PATH="${DENO_INSTALL}/bin:${PATH}"

RUN curl -fsSL https://deno.land/install.sh | sh && \
    ${DENO_INSTALL}/bin/deno upgrade --canary

WORKDIR /workspace

COPY assets/icon.ico ./assets/icon.ico
COPY dist/build/index.js ./bundle.js

ARG CACHE_BUST=1
ARG DENO_FLAGS=""

RUN mkdir -p /out && \
    deno compile \
      --allow-all \
      --no-check \
      --no-config \
      --unsafely-ignore-certificate-errors \
      --target x86_64-pc-windows-msvc \
      --engine v8 \
      --icon assets/icon.ico \
      $DENO_FLAGS \
      --output /out/raf-core.exe \
      bundle.js

CMD ["sh", "-c", "mkdir -p /dist/app && cp /out/raf-core.exe /dist/app/raf-core.exe"]
