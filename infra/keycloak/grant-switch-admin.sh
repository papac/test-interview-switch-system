#!/bin/sh
# Donne au compte de service de switch-api les droits d'administration des
# clients du realm switch (inscription des participants par l'API).
# Utile seulement sur une pile démarrée avant cet ajout : Keycloak n'importe
# realm-switch.json qu'à la création du realm. Dev uniquement (admin/admin).
#   sh infra/keycloak/grant-switch-admin.sh
set -e
kc() { docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@"; }
kc config credentials --server http://localhost:8080 --realm master --user admin --password admin >/dev/null
for role in manage-clients view-clients query-clients manage-users view-users query-users; do
  kc add-roles -r switch --uusername service-account-switch-api --cclientid realm-management --rolename "$role"
done
echo "switch-api : droits d'administration des clients accordés"
