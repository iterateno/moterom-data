FROM gcr.io/distroless/nodejs24-debian13

ENV PORT 8080
COPY ./src /moterom-data

CMD ["/moterom-data/index.js"]
