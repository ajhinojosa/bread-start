FROM node:22-alpine
WORKDIR /app
COPY server.js ./
COPY public ./public
COPY views ./views
ENV DATA_DIR=/data
CMD ["node","server.js"]
