FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg ca-certificates gosu python3 python3-venv make g++ \
    && rm -rf /var/lib/apt/lists/*
# Optional YouTube compatibility test, explicitly requested by the server owner.
# It can be disabled with YOUTUBE_ENABLED=false in Render Environment.
# The 2026-11-14 nightly includes the upstream youtube web_embedded policy fix
# (yt-dlp/yt-dlp#18051). Pin its source commit; do NOT pull a moving nightly.
# yt-dlp[default] installs yt-dlp-ejs for JavaScript challenges; Node 24 is
# already present in this image and is selected in src/youtube.mjs.
# Building requires GitHub access; a failed download must not silently deploy
# an older extractor as if the nightly were installed.
RUN python3 --version && python3 -m venv /opt/yt-dlp && \
    /opt/yt-dlp/bin/pip install --no-cache-dir --upgrade \
    "yt-dlp[default] @ https://github.com/yt-dlp/yt-dlp/archive/ee25591.tar.gz" && \
    /opt/yt-dlp/bin/yt-dlp --version && \
    /opt/yt-dlp/bin/pip show yt-dlp-ejs >/dev/null && echo "YouTube EJS scripts installed"
ENV YTDLP_BIN=/opt/yt-dlp/bin/yt-dlp
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && \
    node -e "const {OpusEncoder}=require('@discordjs/opus'); const enc=new OpusEncoder(48000,2); const pcm=Buffer.alloc(3840); const opus=enc.encode(pcm); if (!opus.length) throw Error('Opus encoder returned empty output'); console.log('Discord native Opus encoder OK')"
COPY src ./src
# Verify the exact installed Discord/Prism/native encoder path, including high-rate readback.
RUN node --input-type=module -e "import {createAudioResource,StreamType} from '@discordjs/voice'; import {Readable} from 'node:stream'; import {configureOpus} from './src/opus-quality.mjs'; const r=createAudioResource(Readable.from([Buffer.alloc(3840)]),{inputType:StreamType.Raw}); const h=configureOpus(r.encoder,256000,256000); if(!h.encoderVerified||h.bitrate!==256000) throw Error('Native Opus high bitrate readback failed'); r.playStream.destroy(); console.log('Native Opus 256 kbps readback OK')"
COPY fight-assets ./fight-assets
COPY studio ./studio
COPY live ./live
COPY activity ./activity
COPY broadcast ./broadcast
COPY live-studio ./live-studio
RUN npm run build:activity
COPY docker-entrypoint.sh ./docker-entrypoint.sh
ENV NODE_ENV=production DATA_DIR=/data YOUTUBE_ENABLED=true
RUN mkdir -p /data && chown -R node:node /app /data && chmod +x /app/docker-entrypoint.sh
ENTRYPOINT ["/app/docker-entrypoint.sh"]
