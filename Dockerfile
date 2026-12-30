FROM node:24-alpine AS build
WORKDIR /app
COPY package.json ./
RUN npm install --global pnpm@11.25.0
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json index.html ./
COPY src ./src
COPY server/theme-ids.mjs ./server/theme-ids.mjs
COPY server/theme-ids.d.mts ./server/theme-ids.d.mts
COPY server/achievement-rules.mjs ./server/achievement-rules.mjs
COPY server/achievement-rules.d.mts ./server/achievement-rules.d.mts
COPY server/habit-rules.mjs ./server/habit-rules.mjs
COPY server/habit-rules.d.mts ./server/habit-rules.d.mts
COPY server/errors.mjs ./server/errors.mjs
COPY public ./public
RUN pnpm run build
RUN pnpm prune --prod
FROM node:24-alpine
ENV NODE_ENV=production PORT=8080
# Backups run inside the app. Keep this version in step with the database image.
RUN apk add --no-cache postgresql17-client && install -d -o node -g node -m 700 /backups
WORKDIR /app
COPY package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY server ./server
# The only script run inside the container; the rest are for the host.
COPY scripts/reset-password.mjs ./scripts/reset-password.mjs
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:8080/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "server/index.mjs"]
