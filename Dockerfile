FROM node:22-bookworm-slim

# Install OpenSSL for Prisma, CA certificates for outbound API calls,
# yt-dlp (Python) for downloading video captions used by topic tagging, and a font so
# the numbered thumbnail grids sent to the tagging AI render their labels
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates python3 python3-pip fonts-dejavu-core \
  && pip3 install --no-cache-dir --break-system-packages "yt-dlp[default]" \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package manifests and install dependencies
COPY package*.json ./
RUN npm install

# Copy the full source tree
COPY . .

# Generate the Prisma client
RUN npx prisma generate

# Build the Next.js application
RUN npm run build

EXPOSE 3000

# Apply migrations, then supervise separate production web and worker processes
CMD ["sh", "-c", "npx prisma migrate deploy && npm run start:production"]
