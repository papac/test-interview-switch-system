# Exécute la collection Bruno (bruno/) dans la pile Docker.
# Il n'existe pas d'image officielle Bruno sur Docker Hub : on installe la CLI officielle (@usebruno/cli).
FROM node:22-alpine
RUN npm install -g @usebruno/cli@4.4.0
WORKDIR /collection
ENTRYPOINT ["bru"]
CMD ["run", "--env", "docker", "--sandbox", "developer"]
