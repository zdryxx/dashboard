# Politique de sécurité

## Versions maintenues

Seule la dernière version publiée dans [GitHub Releases](https://github.com/zdryxx/dashboard/releases/latest) reçoit des correctifs de sécurité.

## Signaler une vulnérabilité

Si vous découvrez une faille de sécurité (stockage local, parsing de données distantes ou mécanisme de mise à jour) :

* **N'ouvrez pas d'issue publique.**
* Utilisez l'onglet **Security → Advisories → Report a vulnerability** sur ce dépôt GitHub.

## Bonnes pratiques & données locales

* Les configurations sont enregistrées localement dans `%AppData%\MonDashboard` (`settings.json`, `monitors.json`, `custom_apps.json`).
* Sur les versions antérieures utilisant l'ancien module Serveur Média SSH (`≤ 1.2.x`), les identifiants enregistrés sont chiffrés localement via Windows DPAPI (`ProtectedData`, portée `CurrentUser`). À partir du module Supervision léger (`v1.3.0`), aucun identifiant SSH ni clé API n'est requis.
* L'élévation administrateur (`app.manifest`) sert uniquement à la lecture des capteurs matériels et de l'état SMART via `LibreHardwareMonitorLib`.
* En cas d'erreur critique, un journal est écrit dans `%AppData%\MonDashboard\crash.log` : vérifiez qu'aucune adresse IP privée ou chemin personnel ne s'y trouve avant de le partager publiquement.
