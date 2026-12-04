# The loop's scripted reviewer, packaged as the lab's agents are: @spredr/sdk from the package `npm pack` makes of ../sdk.
FROM node:24-alpine
WORKDIR /app
COPY package.json spredr-sdk.tgz ./
RUN npm install --omit=dev --no-audit --no-fund --offline ./spredr-sdk.tgz
COPY agent.mjs cases.json ./
USER node
EXPOSE 8080
CMD ["node", "agent.mjs"]
