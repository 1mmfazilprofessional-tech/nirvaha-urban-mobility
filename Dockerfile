FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
# tsx, TypeScript, and Vite are build/runtime tools in devDependencies.
# Include them explicitly because NODE_ENV=production is set above.
RUN npm install --include=dev --no-audit --no-fund

COPY . .

RUN npm run lint && npm run build

EXPOSE 8080

CMD ["npm", "start"]
