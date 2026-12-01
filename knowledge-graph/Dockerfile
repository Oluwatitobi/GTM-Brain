FROM node:24.22.3-bookworm-slim
WORKDIR /app
COPY knowledge-graph/package*.json ./knowledge-graph/
RUN cd knowledge-graph && npm ci --omit=dev && npm cache clean --force
COPY knowledge-graph ./knowledge-graph
COPY dist ./dist
RUN mkdir -p /data && chown node:node /data
USER node
ENV KG_HOST=0.0.0.0 KG_DATA_DIR=/data PORT=4781
EXPOSE 4781
VOLUME ["/data"]
CMD ["node", "knowledge-graph/cli.mjs", "serve-accounts"]
