FROM node:22.23-slim
WORKDIR /app

COPY package*.json .
RUN npm install

COPY . .
EXPOSE 3000 
CMD ["npm", "run", "dev"]
