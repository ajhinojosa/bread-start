FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY public ./public
COPY views ./views
ENV DATA_DIR=/data
CMD ["node","server.js"]
