# MonDashboard

![Version](https://img.shields.io/github/v/release/zdryxx/dashboard?label=Version&color=0078D4)
![Platform](https://img.shields.io/badge/Platform-Windows%2011%20(x64)-blue)
![Framework](https://img.shields.io/badge/.NET-8.0%20WPF-512BD4)
![License](https://img.shields.io/github/license/zdryxx/dashboard)

Application Windows native (**C# / .NET 8 / WPF**) permettant de centraliser le monitoring matériel, la gestion des logiciels/jeux, des routines audio et la supervision de services réseau ou web — sans navigateur web ni serveur local.

<!-- Dépose tes captures dans docs/screenshots/overview.png puis retire les balises de commentaire ci-dessous -->
<!-- ![Aperçu de MonDashboard](docs/screenshots/overview.png) -->

## Fonctionnalités

* **Monitoring matériel & réseau temps réel :** Charge et températures CPU/GPU (`LibreHardwareMonitorLib`), RAM, débit réseau dynamique (`Kbps`/`Mbps`), latence/perte de paquets et santé SMART des disques.
* **Logiciels & Jeux :** Suivi et mise à jour des applications via **Winget**, détection d'applis portables / **GitHub Releases** et bibliothèque de jeux multi-launchers (Steam, Epic, etc.).
* **Supervision façon Uptime Kuma :** Surveillance légère de sites web (`HTTP/HTTPS`), endpoints **`/api/health`**, machines sur le réseau (`Ping`) et ports `TCP`, avec historique des 30 derniers contrôles et réveil **Wake-on-LAN** optionnel *(remplace l'ancien module Serveur Média SSH à partir de la `v1.3.0`)*.
* **Routines :** Bascule rapide du périphérique audio, volume et profils de lancement (ex. Mode Jeu).
* **Personnalisation & deux styles visuels :** Bascule en direct entre **Windows 11 (Natif)** et **Futuriste (Glass HUD)** (cartes translucides, jauges circulaires, fond d'ambiance et transitions fluides), thèmes Sombre / Clair / Système, effets Mica / Acrylic, couleur d'accentuation, mode compact et visibilité des cartes.
* **Mises à jour automatiques :** Vérification et installation silencieuse via **GitHub Releases**.

## Téléchargement & Installation

1. Téléchargez la dernière version de **`MonDashboard_Setup.exe`** depuis la page [**Releases**](https://github.com/zdryxx/dashboard/releases/latest).
2. Lancez l'installeur et suivez les étapes.

> **Notes importantes (Windows 11) :**
> * **SmartScreen :** L'exécutable n'étant pas signé par un certificat commercial, Windows peut afficher *« Windows a protégé votre PC »*. Cliquez sur **Informations complémentaires** → **Exécuter quand même**.
> * **Droits administrateur :** Requis au lancement pour lire les sondes matérielles (températures CPU/GPU et état SMART des disques).
> * **Antivirus :** `LibreHardwareMonitorLib` utilisant un pilote bas niveau pour lire les capteurs, certains antivirus peuvent signaler un faux positif.
> * **Confidentialité :** Toutes vos configurations sont stockées localement dans `%AppData%\MonDashboard`.

## Compiler depuis les sources

**Prérequis :** Windows 10/11 (x64), [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0), et [Inno Setup](https://jrsoftware.org/isinfo.php) (optionnel, pour générer l'installeur `MonDashboard.iss`).

```powershell
git clone [https://github.com/zdryxx/dashboard.git](https://github.com/zdryxx/dashboard.git)
cd dashboard/MonDashboard

dotnet publish -c Release -r win-x64 --self-contained true `
  -p:PublishSingleFile=true `
  -p:IncludeNativeLibrariesForSelfExtract=true `
  -p:EnableCompressionInSingleFile=true `
  -p:DebugType=None -p:DebugSymbols=false
```

Les releases et l'installeur `MonDashboard_Setup.exe` sont également générés automatiquement via **GitHub Actions**.

## Stack & Bibliothèques tierces

* [WPF-UI](https://github.com/lepoco/wpfui) (MIT)
* [CommunityToolkit.Mvvm](https://github.com/CommunityToolkit/dotnet) (MIT)
* [LibreHardwareMonitorLib](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) (MPL-2.0)
* [LiveChartsCore](https://github.com/beto-rodriguez/LiveCharts2) (MIT)
* [AudioSwitcher.AudioApi.CoreAudio](https://github.com/xenolightning/AudioSwitcher_v1) (Ms-PL)
* [SSH.NET](https://github.com/sshnet/SSH.NET) (MIT) *(utilisé sur les versions `≤ 1.2.x`, retiré à partir de la `v1.3.0`)*

## Licence

Distribué sous licence **MIT**. Voir le fichier [`LICENSE`](LICENSE) pour plus d'informations.
