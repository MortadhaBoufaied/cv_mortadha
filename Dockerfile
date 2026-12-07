# CVBuildr Pro — container image for Vercel (Container preset)
FROM node:22-alpine

WORKDIR /app

# Install production dependencies only
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY app ./app
COPY config ./config

# Vercel routes traffic to port 80 by default; the server must listen on 0.0.0.0.
# /tmp is the writable (ephemeral) location for runtime JSON data.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=80 \
    CVBUILDR_DATA_DIR=/tmp/cvbuildr

EXPOSE 80
CMD ["node", "config/server.js"]
