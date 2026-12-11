PROJECT_ID := leo-logs
REGION := us-central1
CLOUD_SQL_INSTANCE := leo-logs:us-central1:playground-db-2

SERVER_SERVICE_NAME := grocery-goose-server
WEB_UI_SERVICE_NAME := grocery-goose-web-ui

GIT_SHA := $(shell git rev-parse --short HEAD)
REGISTRY := $(REGION)-docker.pkg.dev/$(PROJECT_ID)

SERVER_IMAGE_TAG := $(REGISTRY)/$(SERVER_SERVICE_NAME)/$(SERVER_SERVICE_NAME):$(GIT_SHA)
WEB_UI_IMAGE_TAG := $(REGISTRY)/$(WEB_UI_SERVICE_NAME)/$(WEB_UI_SERVICE_NAME):$(GIT_SHA)

# Cloud Run gives each service a fixed address made from its name and the
# project number, so each service can know the other's before either exists.
PROJECT_NUMBER = $(shell gcloud projects describe $(PROJECT_ID) --format='value(projectNumber)')
SERVER_URL = https://$(SERVER_SERVICE_NAME)-$(PROJECT_NUMBER).$(REGION).run.app
WEB_UI_URL = https://$(WEB_UI_SERVICE_NAME)-$(PROJECT_NUMBER).$(REGION).run.app

# The web app's own domain. The server only accepts pages from it and from WEB_UI_URL.
WEB_UI_DOMAIN := grocerygoose.stevenwexler.me

.PHONY: help deploy-server deploy-web-ui deploy-full-stack

help:
	@echo "Deployment:"
	@echo "  make deploy-server        - Build, push, and deploy the server to Cloud Run"
	@echo "  make deploy-web-ui        - Build, push, and deploy the web app to Cloud Run"
	@echo "  make deploy-full-stack    - Deploy the server, then the web app"

# The image includes server/.env. The settings below take precedence over it.
#
# Keep these, because AI replies and browsers keep working after a request ends:
# - --no-cpu-throttling: otherwise Cloud Run nearly stops the CPU between requests.
# - --min-instances 1: otherwise Cloud Run shuts the server down when idle,
#   cutting off replies and browsers mid-way. This costs money even when unused.
# - --max-instances 1: live updates, Stop and one reply at a time are kept in
#   the server's memory, so a second server would miss them.
# - --timeout 3600: live chat updates use one long request. Pages reconnect when it ends.
#
# WEB_APP_URL lists every address the pages are served from. The server turns down
# requests from pages anywhere else. "^@^" makes @ separate the settings instead of a
# comma, because WEB_APP_URL itself has commas in it.
deploy-server:
	@echo "📦 Building server Docker image..."
	docker buildx build --platform linux/amd64 \
		-f docker/Dockerfile.server \
		-t $(SERVER_IMAGE_TAG) \
		--load server
	@echo "📤 Pushing server to Artifact Registry..."
	docker push $(SERVER_IMAGE_TAG)
	@echo "🌐 Deploying server to Cloud Run..."
	gcloud run deploy $(SERVER_SERVICE_NAME) \
		--project $(PROJECT_ID) \
		--image $(SERVER_IMAGE_TAG) \
		--region $(REGION) \
		--platform managed \
		--allow-unauthenticated \
		--port 8080 \
		--memory 1Gi \
		--cpu 1 \
		--timeout 3600 \
		--no-cpu-throttling \
		--min-instances 1 \
		--max-instances 1 \
		--cpu-boost \
		--add-cloudsql-instances=$(CLOUD_SQL_INSTANCE) \
		--update-env-vars="^@^DATABASE_HOST=/cloudsql/$(CLOUD_SQL_INSTANCE)@WEB_APP_URL=$(WEB_UI_URL),https://$(WEB_UI_DOMAIN)"
	@echo "✅ Server deployment complete: $(SERVER_URL)"

# The web app forwards /api to the server, so its timeout matches the server's.
deploy-web-ui:
	@echo "📦 Building web app Docker image..."
	docker buildx build --platform linux/amd64 \
		-f docker/Dockerfile.webui \
		-t $(WEB_UI_IMAGE_TAG) \
		--load web-ui
	@echo "📤 Pushing web app to Artifact Registry..."
	docker push $(WEB_UI_IMAGE_TAG)
	@echo "🌐 Deploying web app to Cloud Run..."
	gcloud run deploy $(WEB_UI_SERVICE_NAME) \
		--project $(PROJECT_ID) \
		--image $(WEB_UI_IMAGE_TAG) \
		--region $(REGION) \
		--platform managed \
		--allow-unauthenticated \
		--port 8080 \
		--memory 512Mi \
		--cpu 1 \
		--timeout 3600 \
		--max-instances 1 \
		--cpu-boost \
		--update-env-vars="API_URL=$(SERVER_URL)"
	@echo "✅ Web app deployment complete: $(WEB_UI_URL)"

deploy-full-stack:
	@echo "🚀 Starting full-stack deployment..."
	$(MAKE) deploy-server
	$(MAKE) deploy-web-ui
	@echo "✅ Full-stack deployment complete!"
