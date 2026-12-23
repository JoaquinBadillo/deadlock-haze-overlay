FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.json ./
RUN npm install

COPY src ./src
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ARG BASE_PATH=
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4321
ENV BASE_PATH=${BASE_PATH}

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./package.json

EXPOSE 4321

CMD ["node", "./dist/server.js"]
