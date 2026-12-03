# ── Stage 1: Dependencies ─────────────────────────────────────
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

# ── Stage 2: Build ────────────────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci
COPY . .

# Remove files not needed for build
RUN rm -f prisma/seed.ts

# Generate Prisma client (dummy URL — generate doesn't connect)
ENV DATABASE_URL="postgres://dummy:dummy@localhost:5432/dummy"
RUN npx prisma generate

# NEXT_PUBLIC_ vars are baked in at build time
ARG NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
ARG NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET
ARG NEXT_PUBLIC_LIGHTSPEED_CONFIGURED
ENV NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=$NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
ENV NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=$NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET
ENV NEXT_PUBLIC_LIGHTSPEED_CONFIGURED=$NEXT_PUBLIC_LIGHTSPEED_CONFIGURED

# Build Next.js (standalone output)
RUN npm run build

# Ask Claude (Managers area) reads the app's own source as it is live, to
# answer "how does this work". A text-only copy: src without the generated
# Prisma client, the schema, the .md notes in docs, AGENTS.md, and
# CHANGELOG.txt (git log, written by scripts/deploy.sh; empty if missing).
# See src/lib/claude-ask/knowledge.ts.
RUN mkdir -p knowledge/prisma knowledge/docs \
 && cp -r src knowledge/src && rm -rf knowledge/src/generated \
 && cp prisma/schema.prisma knowledge/prisma/ \
 && (cd docs && find . -name '*.md' | tar -cf - -T -) | (cd knowledge/docs && tar -xf -) \
 && cp AGENTS.md knowledge/ \
 && (cp CHANGELOG.txt knowledge/ 2>/dev/null || touch knowledge/CHANGELOG.txt)

# ── Stage 3: Production ──────────────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Copy standalone build
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/src/generated ./src/generated
COPY --from=builder /app/knowledge ./knowledge
ENV ASK_KNOWLEDGE_DIR=/app/knowledge

# Writable dir for invoice PDF storage. Owned by the runtime user so the
# Gmail invoice cron can mkdir per-supplier subfolders without EACCES.
# Mount a docker volume here in docker-compose so PDFs survive deploys.
RUN mkdir -p /app/data/invoices && chown -R nextjs:nodejs /app/data

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node", "server.js"]
