# The API. It brings the Prisma CLI and the migrations, so the same image prepares the database.
# Build from the root of the repository: docker build -f infra/docker/api.Dockerfile .

FROM node:24.24.0-alpine AS manifests
RUN npm install --global pnpm@10.28.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/desktop/package.json apps/desktop/
COPY packages/shared/package.json packages/shared/
COPY packages/config/package.json packages/config/

FROM manifests AS build
RUN pnpm install --frozen-lockfile --filter @eclipse/api...
COPY . .
RUN pnpm --filter @eclipse/api... build

# Without the tools for building and testing.
FROM manifests AS dependencies
RUN pnpm install --frozen-lockfile --prod --filter @eclipse/api...

FROM node:24.24.0-alpine
ENV NODE_ENV=production
WORKDIR /repo/apps/api
COPY --from=dependencies /repo /repo
COPY --from=build /repo/packages/shared/dist /repo/packages/shared/dist
COPY --from=build /repo/apps/api/dist ./dist
COPY apps/api/prisma.config.ts ./
COPY apps/api/prisma ./prisma
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
