.PHONY: up down reset test test-int test-e2e spike bench bruno logs

up:        ## Lance toute la pile
	docker compose up -d --build --wait

down:      ## Arrête la pile
	docker compose down

reset:     ## Arrête la pile et efface les volumes
	docker compose down -v

test:      ## Tests unitaires + garde d'architecture
	npm test

test-int:  ## Tests d'intégration (pile démarrée)
	npm run test:int

test-e2e:  ## Tests de bout en bout (pile démarrée)
	npm run test:e2e

spike:     ## Spike de concurrence Blnk
	npm run test:spike

bench:     ## Mesures de performance
	npm run bench -- --scenario steady --duration 300 --rate 20
	npm run bench -- --scenario ramp

bruno:     ## Exécute la collection Bruno dans la pile (image Docker)
	docker compose --profile tools run --rm --build bruno

logs:      ## Suit les logs des services du switch
	docker compose logs -f switch-api switch-notifier switch-cycles
