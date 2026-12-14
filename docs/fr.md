# TP-Link Easy Smart

Suit vos **switchs TP-Link Easy Smart** (TL-SG105E, TL-SG108E, TL-SG108PE,
TL-SG116E, TL-SG1016DE…) sur votre réseau local, par leur interface web : le
lien, les paquets et les erreurs de chaque port, la puissance délivrée par
chaque port PoE et, si vous l'autorisez, le PoE d'un port allumé, coupé ou
redémarré.

> **Développée sans le matériel : vos retours sont les bienvenus.**
> L'intégration a été testée contre un faux switch qui sert des pages
> capturées sur un vrai TL-SG108E et des pages calquées sur celles des modèles
> PoE, pas contre un vrai switch. Signalez ce que vous constatez dans les
> [issues](https://github.com/guim31/gladys-tplink-easy-smart/issues) ou sur le
> forum de Gladys.

Cette intégration n'est pas affiliée à TP-Link.

## Ce qu'il vous faut

- Gladys Assistant 5.2.0 ou plus récent.
- Un ou plusieurs switchs TP-Link Easy Smart avec leur interface web active
  (elle l'est par défaut), firmware ancien ou récent.
- Le nom d'utilisateur et le mot de passe de cette interface web (admin tant
  que vous ne les avez pas changés), et une adresse fixe pour chaque switch
  dans votre box.

L'« Easy Smart Configuration Utility » n'est pas nécessaire. Les switchs Smart
(JetStream) et Omada ont une autre interface et ne sont pas pris en charge : le
test de connexion le dit.

## Mise en place

### La configuration

- **Adresses des switchs** : les adresses IP des switchs, séparées par des
  virgules (`192.168.0.1, 192.168.0.2`). En HTTP simple, port 80 sauf si vous
  en indiquez un autre (`192.168.0.1:8080`).
- **Nom d'utilisateur** et **Mot de passe** : ceux de l'interface web,
  communs à tous les switchs de la liste.
- **Ports suivis** : les ports qui ont leur propre appareil dans Gladys, par
  exemple `1-4, 8`. Vide : tous les ports.
- **Intervalle de rafraîchissement** : la fréquence de lecture de chaque
  switch, 1 minute par défaut.
- **Autoriser la commande du PoE** : décoché par défaut. Coché, Gladys peut
  allumer, couper ou redémarrer le PoE d'un port : une caméra ou une borne
  Wi-Fi alimentée par le switch perd son alimentation. Décochez-le pour rester
  en lecture seule.
- **Langue des noms** : la langue des noms d'appareils et de fonctionnalités,
  fixés à leur ajout dans Gladys.

Utilisez ensuite **Tester la connexion** : elle se reconnecte à chaque switch
et donne, pour chacun, son modèle, son firmware et ses ports actifs, ou ce qui
ne va pas.

### Ajouter les appareils

Le switch et chaque port suivi apparaissent dans l'onglet **Découverte** de
l'intégration. Ajoutez ceux que vous voulez : leurs fonctionnalités reçoivent
leurs valeurs à la lecture suivante.

## Les appareils

Ils sont identifiés par l'adresse MAC du switch : changer son adresse IP
conserve leur historique.

### Le switch

Nommé d'après sa description dans son interface web (ou son modèle) :

- **En ligne** : 1 tant que le switch répond.
- **Ports actifs** : le nombre de ports qui ont un lien, parmi tous ses ports.
- **Puissance PoE (totale)** : sur un modèle PoE, la puissance délivrée par
  l'ensemble des ports PoE, en watts.

### Les ports

Un appareil par port suivi (« Garage port 3 ») :

- **Lien** : 1 quand un câble est branché et que le lien est établi ;
- **Vitesse** : la vitesse du lien en Mbit/s, 0 sans lien ;
- **Paquets reçus par seconde** et **Paquets envoyés par seconde** : en
  moyenne sur l'intervalle de rafraîchissement, d'après les compteurs de deux
  lectures (ces switchs comptent des paquets, pas des octets) ;
- **Erreurs** : les paquets en erreur reçus et envoyés depuis la remise à zéro
  des compteurs (un câble ou un connecteur qui se dégrade) ;
- sur un port PoE, **PoE** : 1 quand son PoE est activé (un interrupteur
  utilisable seulement si la commande du PoE est autorisée), et **Puissance
  PoE** : ce qu'il délivre, en watts.

Après avoir coché ou décoché **Autoriser la commande du PoE**, utilisez
**Mettre à jour** sur les ports dans l'onglet Découverte pour que les
fonctionnalités PoE suivent.

## Tableau de bord

Le widget **Switch TP-Link** affiche un switch (celui choisi dans ses réglages,
sinon le premier) : les ports actifs, la puissance PoE totale, puis une ligne
par port connecté avec sa vitesse et sa puissance PoE (« Tous les ports » dans
**Ports affichés** liste chaque port, 10 au plus). **Afficher la puissance
PoE** masque les valeurs PoE. Quand la commande du PoE est autorisée, un bouton
**Redémarrer un port PoE** demande le port, puis une confirmation ; **Afficher
le bouton de redémarrage** le masque.

## Scènes

### Déclencheurs

- **Port de switch tombé** : un port qui avait un lien à la lecture précédente
  l'a perdu (câble débranché, appareil éteint ou planté). Filtres : le switch
  et le numéro du port, vides pour tous. Variables : le switch, le port et le
  nom de son appareil. Une commande PoE de l'intégration ne le déclenche
  jamais pour son port, pendant quelques minutes.
- **Switch injoignable** : un switch ne répond plus, deux lectures de suite.
  Variables : le switch et la raison.
- **Switch de nouveau joignable** : il répond de nouveau, avec la durée de la
  coupure en minutes.

### Actions

Les deux sont refusées (la scène le note et continue) si **Autoriser la
commande du PoE** n'est pas coché :

- **Allumer ou couper le PoE d'un port** : le switch, le numéro du port,
  allumé ou coupé. La page PoE est relue après la commande : l'action échoue si
  le switch ne l'a pas appliquée.
- **Redémarrer le PoE d'un port** : coupe le PoE du port 5 secondes, puis le
  rallume ; l'appareil qu'il alimente redémarre.

Si un appareil de port est choisi à la place du switch, c'est son port qui est
commandé.

### Idées de scènes

- « Port de switch tombé » sur le port d'une caméra → une notification avec
  `{{triggerEvent.data.port_name}}`.
- Chaque nuit à 1 h, **Allumer ou couper le PoE d'un port** pour couper le
  port d'une borne Wi-Fi, et le rallumer à 7 h.
- Une borne Wi-Fi ne répond plus au ping → **Redémarrer le PoE d'un port**.

## Fréquence de lecture des switchs

À chaque intervalle de rafraîchissement, chaque switch est lu : sa page
système, ses statistiques de ports et, sur un modèle PoE, sa page PoE. La
session est conservée entre deux lectures et fermée à l'arrêt de
l'intégration. Seules les valeurs qui changent sont envoyées à Gladys.

## Dépannage

- **Nom d'utilisateur ou mot de passe refusé par le switch** : vérifiez-les
  dans l'interface web. Après un refus, l'intégration attend 5 minutes avant de
  réessayer (le switch peut bloquer son interface après quelques échecs).
- **Trop d'utilisateurs connectés** : déconnectez-vous de l'interface web dans
  votre navigateur, ou attendez l'expiration de sa session.
- **Le switch demande un nouveau mot de passe** : après une réinitialisation,
  le switch exige un nouveau mot de passe avant toute chose. Définissez-le dans
  son interface web, puis dans la configuration : l'intégration n'envoie
  jamais un mot de passe que le switch prendrait comme nouveau.
- **Pas de switch TP-Link Easy Smart à cette adresse** : quelque chose répond,
  mais pas la page de connexion d'un switch Easy Smart.
- **Le switch ne répond pas à cette adresse** : vérifiez l'adresse et que
  Gladys atteint le réseau du switch.
- Avec `LOG_LEVEL=debug`, les logs montrent chaque lecture.

## Limites

- L'interface web de ces switchs garde très peu de sessions : vous connecter
  depuis votre navigateur peut déconnecter l'intégration, et inversement.
  L'intégration se reconnecte à la lecture suivante.
- Le mot de passe circule en clair sur votre réseau, et la session en HTTP
  simple : c'est le fonctionnement du switch. Gardez-le sur un réseau de
  confiance.
- Ces switchs comptent des paquets, pas des octets : pas de débit en Mbit/s.
  Les paquets par seconde sont des moyennes sur l'intervalle de
  rafraîchissement.
- Ports, PoE et noms sont lus ; les VLAN, les réglages des ports, la QoS, le
  budget PoE et le redémarrage du switch ne sont pas gérés.
- Crédits : le protocole vient de
  [hass_tplink_easy_smart](https://github.com/vmakeev/hass_tplink_easy_smart)
  de Vladimir Makeev (MIT), l'intégration Home Assistant ; les pages du
  TL-SG108E des tests ont été publiées par
  [Jitsusama/core.nix](https://github.com/Jitsusama/core.nix) (MIT), et les
  pages de connexion et PoE suivent
  [tplink-easysmart-mcp](https://github.com/ebenezer-isaac/tplink-easysmart-mcp)
  (MIT).
