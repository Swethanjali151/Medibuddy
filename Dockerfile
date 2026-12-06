# Stage 1: Build React + Vite + Tailwind frontend
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
COPY client/package*.json ./client/
RUN npm --prefix client ci --include=dev --no-audit --no-fund

COPY client ./client
RUN npm --prefix client run build

# Stage 2: Production runtime image
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001
ENV DB_DRIVER=auto

COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY server ./server
COPY database ./database
COPY submission ./submission
COPY --from=builder /app/client/dist ./client/dist

RUN mkdir -p /app/data

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
