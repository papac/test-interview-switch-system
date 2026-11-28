# Document d'architecture

Diagramme : [architecture-diagram.md](architecture-diagram.md). Mesures de référence : [performance.md](performance.md).

## Ce qui casse en premier à 40 participants et 500 paiements/s

Aujourd'hui, avec 3 participants : saturation entre **48 et 97 paiements/s** selon la charge de la machine (mesures du
27 et du 28/11), et c'est Blnk qui limite.

1. **Les positions chaudes dans Blnk.** Chaque paiement écrit sur deux soldes. Blnk les verrouille, et en cas de
   collision il attend environ 1 s avant de réessayer. Le switch fait donc la queue avant Blnk, ce qui sérialise les
   écritures d'un même participant. Un gros participant (30 % du trafic, soit 150 paiements/s) est alors plafonné par
   le temps de service de Blnk sur son unique solde (6–20 ms), soit 50 à 150 paiements/s. **C'est le premier mur.**
2. **Une connexion Postgres reste tenue pendant l'appel à Blnk**, pour garder le verrou de cycle. La queue de latence
   de Blnk peut donc immobiliser des dizaines de connexions.
3. **L'outbox** : interrogée toutes les 200 ms par un seul notifier, avec un compteur par participant verrouillé jusqu'au
   commit. À 1 000 événements/s, il faut paralléliser la livraison.
4. **L'introspection Keycloak** : le cache est local à chaque processus. Avec plusieurs réplicas de l'API, chacun
   interroge Keycloak.
5. **La clôture** : son coût est linéaire en nombre de participants (environ 80 appels Blnk pour 40). Négligeable.

## Ce que je change

- **Découper chaque position en sous-soldes.** La limite d'un participant est répartie en N tranches, soit N soldes
  Blnk. Un paiement choisit sa tranche par hachage de sa référence, et passe à une autre si elle est pleine. Le
  plafond d'exposition reste exact (c'est la somme des tranches), et le débit est multiplié par N.
- **Raccourcir la transaction de paiement.** Le verrou de cycle tenu pendant l'appel est remplacé par une « époque » :
  le numéro de cycle est lu à l'entrée et revérifié au commit. Blnk est appelé hors transaction. La récupération
  couvre déjà un crash entre les deux. PgBouncer en mode transaction.
- **Accélérer l'outbox.** `LISTEN/NOTIFY` réveille les notifiers, qu'on peut multiplier sans risque grâce à
  `SKIP LOCKED`. Au-delà, l'outbox alimente une file (NATS JetStream ou Kafka) partitionnée par participant, sans
  double écriture.
- **Révoquer sans interroger Keycloak à chaque fois.** Cache partagé indexé par `jti`, ou révocation poussée par les
  événements d'administration Keycloak. Les jetons restent courts.
- **Monter en charge.** Plusieurs réplicas de l'API, qui est sans état. Postgres en haute disponibilité avec une
  réplique pour les lectures. Blnk sur plusieurs instances.

## Ajouter un règlement en USDC

Le flag `settlement.usdc` produit déjà, à la clôture, une instruction USDC simulée : conversion au taux figé de la
clôture, 6 décimales. Pour le rendre réel :

1. **Un port `SettlementRail`**, avec un adaptateur « agent de règlement XOF » et un adaptateur « USDC ». Le second
   passe par un dépositaire régulé (Circle, Fireblocks…) qui détient les clés.
2. **Une adresse de règlement par participant**, vérifiée et mise en liste blanche, avec son réseau. Le rail est choisi
   par le flag, par participant.
3. **Un taux figé et signé à la clôture**, inscrit dans le fichier de règlement. L'écart de change va sur un compte
   Blnk dédié, et les soldes en USDC ont une précision de 1e6.
4. **Le cycle passe à `SETTLED` après N confirmations on-chain**, signalées par le webhook du dépositaire. En cas
   d'échec : nouvelle tentative, ou repli sur le rail XOF.

## Risques majeurs

**Réglementaires**
- **Agrément BCEAO.** Il est obligatoire pour opérer un système de paiement dans l'UEMOA, et les participants doivent
  eux-mêmes être agréés.
- **Stablecoins.** Ils ne sont pas autorisés aujourd'hui pour régler en zone UEMOA. Le rail USDC ne peut viser que
  des flux transfrontaliers, après validation juridique. Le flag permet de ne l'activer que là où c'est permis.
- **LBC/FT.** Il faut un filtrage sur les listes de sanctions, des déclarations de soupçon et une conservation des
  transactions (10 ans, à confirmer). Le filtrage n'est pas encore branché ; un port est prévu.
- **Données personnelles et lieu d'hébergement.** Les logs ne contiennent aucune donnée personnelle. L'hébergement
  doit rester dans la zone.

**Techniques**
- **Blnk en version 0.x.** Son comportement peut changer, et sa queue de latence dicte la nôtre. Atténuation :
  version épinglée, un seul adaptateur, et des tests de contrat (spike et intégration) rejoués à chaque montée de
  version.
- **Points uniques de défaillance.** Un seul Postgres et un seul Blnk dans cette pile.
- **Clés stockées en fichier.** La clé du switch et la clé d'API Blnk iraient dans un KMS/HSM, avec rotation (le JWKS
  accepte plusieurs `kid`).
- **Annulation au-delà de la limite.** C'est assumé et tracé, mais à encadrer par contrat.
- **Rapprochement en écart à la clôture.** Le cycle reste `CLOSING` sans émettre de fichier, et il faut une
  intervention humaine. Une alerte est à brancher.
