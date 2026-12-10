# Keep in step with .nvmrc (used by CI)
FROM node:24-alpine
WORKDIR /app

# Copy package files first so Docker caches the install step
COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

RUN mkdir -p /app/uploads \
    && chown -R node:node /app

ENV NODE_ENV=production
EXPOSE 3000
USER node
CMD ["node", "index.js"]