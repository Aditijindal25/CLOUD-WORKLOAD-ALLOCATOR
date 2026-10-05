FROM node:24-alpine AS dependencies
WORKDIR /workspace
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine AS builder
WORKDIR /workspace
COPY --from=dependencies /workspace/node_modules ./node_modules
COPY . .
ENV NODE_ENV=production
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /workspace
ENV NODE_ENV=production
COPY --from=builder /workspace/package.json ./package.json
COPY --from=builder /workspace/node_modules ./node_modules
COPY --from=builder /workspace/apps/dashboard/next.config.ts ./apps/dashboard/next.config.ts
COPY --from=builder /workspace/apps/dashboard/package.json ./apps/dashboard/package.json
COPY --from=builder /workspace/apps/dashboard/.next-theme-build ./apps/dashboard/.next-theme-build
COPY --from=builder /workspace/apps/dashboard/public ./apps/dashboard/public
EXPOSE 3000
CMD ["npm", "run", "start"]