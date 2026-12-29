# Use Node.js 24 slim as the base image
FROM node:24-slim

# Set working directory
WORKDIR /app

# Copy package.json and install Node dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy the rest of the server code
COPY index.js config.js ./
COPY routes ./routes
COPY services ./services

# Run as the unprivileged built-in node user
USER node

# Set production environment
ENV NODE_ENV=production

# Expose port 5000
EXPOSE 5000

# Health check — Docker/orchestrator can detect unhealthy containers
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"

# Start the Node.js server
CMD ["node", "index.js"]
