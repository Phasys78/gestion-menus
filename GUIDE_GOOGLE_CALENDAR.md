# Guide — Se connecter à Google Calendar (gratuit, ~10 minutes)

Cette connexion est **optionnelle**. Elle permet d'envoyer les repas directement dans ton agenda Google (bouton « 📤 Envoyer vers Google Calendar » dans l'onglet Planning). L'export `.ics` reste disponible et fonctionne sans rien configurer.

> 💡 Le **Client ID** que tu vas créer n'est pas un secret : il identifie seulement l'application auprès de Google. Tu peux le copier dans l'onglet **Options** de l'appli.

---

## 1. Créer un projet Google Cloud (gratuit)

1. Va sur <https://console.cloud.google.com/> et connecte-toi avec ton compte Google.
2. En haut de la page, clique sur le sélecteur de projet → **Nouveau projet**.
3. Nom : `Gestion des menus` → **Créer**.
4. Vérifie que le projet `Gestion des menus` est bien sélectionné en haut de la page.

## 2. Activer l'API Google Calendar

1. Menu ☰ → **API et services** → **Bibliothèque**.
2. Recherche `Google Calendar API`.
3. Clique sur **Google Calendar API** → **Activer**.

## 3. Configurer l'écran de consentement OAuth

1. Menu ☰ → **API et services** → **Écran de consentement OAuth**.
2. Type d'utilisateur : **Externe** → **Créer**.
3. Renseigne :
   - **Nom de l'application** : `Gestion des menus`
   - **E-mail d'assistance** : ton adresse
   - **Coordonnées du développeur** : ton adresse
   - → **Enregistrer et continuer**
4. **Champs d'application (scopes)** → **Ajouter ou supprimer des champs d'application** → coche / ajoute :
   `https://www.googleapis.com/auth/calendar.events`
   (c'est le seul droit demandé : voir et modifier les événements de ton agenda)
   → **Mettre à jour** → **Enregistrer et continuer**.
5. **Utilisateurs test** → **Ajouter des utilisateurs** → saisis **ton adresse Gmail** → **Enregistrer et continuer**.
   ⚠️ **Étape indispensable** : sans cela, Google refusera la connexion (« accès bloqué »).
6. → **Retour au tableau de bord**.

## 4. Créer le Client ID OAuth

1. Menu ☰ → **API et services** → **Identifiants**.
2. **+ Créer des identifiants** → **ID client OAuth**.
3. Type d'application : **Application Web**.
4. Nom : `Gestion des menus (navigateur)`.
5. **Origines JavaScript autorisées** → **Ajouter un URI** → saisis exactement l'origine par laquelle tu ouvres l'appli.
   ⚠️ Règles Google : **HTTPS obligatoire** (sauf `localhost`), **pas d'adresse IP**, **pas de `.local`**, et **pas de chemin** (origine seule, sans slash final).
   - GitHub Pages (recommandé, voir §5) : `https://TON-PSEUDO.github.io`
   - ou Netlify : `https://mon-site.netlify.app`
   - ou en local : `http://localhost:8000`
   Tu peux déclarer plusieurs origines (une par ligne).
6. **URI de redirection autorisés** : rien à mettre (la connexion utilise le « token model »).
7. → **Créer**.
8. Copie le **Client ID** affiché (il se termine par `.apps.googleusercontent.com`).

## 5. Où héberger l'appli (Google exige HTTPS, sauf localhost)

Google **refuse** la connexion depuis : une page ouverte en `file://` (double-clic sur `index.html`), une adresse en `http://` autre que `localhost`, une **adresse IP** (ex. `http://192.168.1.20:5000`) ou un nom en `.local`. Il faut donc une origine en **`https://` avec un vrai nom de domaine**, ou `http://localhost`.

### A. GitHub Pages (recommandé : gratuit, HTTPS, accessible partout, PC + smartphone)

1. Crée un compte sur <https://github.com> (gratuit) si besoin.
2. **New repository** → nom `gestion-menus` → **Public** → *Create repository*.
3. Dans le dépôt : **Add file → Upload files** → dépose `index.html`, `style.css`, `app.js` (pas `backup_v2`, pas ce guide) → **Commit changes**.
4. **Settings → Pages** → *Build and deployment* : Source = **Deploy from a branch**, Branch = **main**, dossier **/ (root)** → **Save**.
5. Attends 1–2 minutes : l'URL s'affiche, du type **`https://TON-PSEUDO.github.io/gestion-menus/`**.
6. Dans ton Client ID (§4.5), ajoute l'origine **`https://TON-PSEUDO.github.io`** (sans `/gestion-menus`, sans slash final).
7. Ouvre l'URL : c'est l'adresse à utiliser sur ton PC **et** sur ton smartphone (ajoute-la à l'écran d'accueil pour l'avoir comme une appli).
8. **Mises à jour** : dépôt → *Add file → Upload files* (mêmes noms de fichiers) → *Commit* → sur ton navigateur **Ctrl+F5** (le cache est court, ~1 min).

> 🔒 Le dépôt peut rester public : les fichiers ne contiennent **aucune donnée personnelle ni clé** (le Client ID est public par nature ; les clés OpenRouter/Gemini restent dans le navigateur de chacun).

### B. Netlify Drop (le plus rapide, sans compte GitHub)

1. Va sur <https://app.netlify.com/drop> et glisse le dossier de l'appli.
2. Tu obtiens aussitôt une URL `https://….netlify.app` (crée un compte gratuit pour la conserver).
3. Ajoute l'origine `https://….netlify.app` dans le Client ID (§4.5).

### C. En local, sur ton PC (pour tester)

**Avec Python** (souvent déjà installé) — dans le dossier de l'appli :
```
py -m http.server 8000
```
puis ouvre <http://localhost:8000/>.

**Avec l'extension VS Code « Live Server »** : clic droit sur `index.html` → *Open with Live Server*.
L'adresse ressemble à `http://127.0.0.1:5500/` → ajoute **cette adresse exacte** dans les origines autorisées (§4.5).

### D. Sur un NAS

- **NAS avec nom de domaine + HTTPS valide** (ex. Synology : DDNS `xxx.synology.me` + certificat Let's Encrypt + reverse proxy 443 vers le dossier web) → ajoute l'origine `https://xxx.synology.me` dans le Client ID : tout fonctionne.
- **QuickConnect** (`https://xxx.quickconnect.to`) : parfois accepté par le navigateur → à tester, même règle d'origine.
- **NAS en `http://IP` ou `.local`** : l'appli fonctionne pour le catalogue, le planning, la liste de courses et l'IA, mais **pas la connexion Google** → utilise l'export `.ics` (bouton dans l'onglet Planning).

> ⚠️ Deux adresses différentes (ex. GitHub Pages et NAS) = deux stockages séparés dans le navigateur : mieux vaut n'en utiliser qu'une seule.

## 6. Se connecter dans l'appli

1. Onglet **⚙️ Options** → panneau **Connexion directe à Google Calendar**.
2. Colle ton **Google Client ID** (il est sauvegardé dans ce navigateur).
3. *(Optionnel)* **Calendrier cible** : laisse `primary` pour ton agenda principal, ou colle l'ID d'un calendrier partagé (ex. `xxxx@group.calendar.google.com` — dans Google Calendar : ⚙️ Paramètres du calendrier → section « Intégrer le calendrier » → ID du calendrier). Ce calendrier doit être partagé en **« Modifier »** avec ton compte.
4. Clique sur **Se connecter à Google Calendar** → choisis ton compte → accepte l'autorisation.
5. Le statut passe à **Connecté (session jusqu'à HHhMM)**.
6. Onglet **🗓️ Planning** → **📤 Envoyer vers Google Calendar**.

La session dure environ 1 heure (jeton Google). Au-delà, le statut repasse à « Déconnecté » : un clic sur « Se connecter » suffit, sans rien reconfigurer.

## 7. Ce que fait (et ne fait pas) l'envoi

- Un événement par repas de la **période affichée** (7 jours par défaut, réglable dans Options → « Nombre de jours à afficher »), aux heures et durées définies dans Options.
- Titre = `Entrée + Plat + Féculent + Légume` (les catégories vides sont ignorées) ; la description contient les ingrédients recalculés pour le nombre de personnes.
- **Un seul événement par créneau** : si tu renvoies, l'événement existant est mis à jour (pas de doublon) ; les événements créés par l'appli qui ne correspondent plus à un repas sont supprimés (une confirmation te les liste avant).
- Les événements sont créés dans le **calendrier cible** choisi dans Options (`primary` par défaut). Si tu changes de calendrier cible plus tard, les événements déjà envoyés dans l'ancien n'y sont pas supprimés automatiquement.
- L'appli ne touche **jamais** aux autres événements de ton agenda (rendez-vous, anniversaires…) : seuls les événements portant son marqueur interne sont gérés.

## 8. Dépannage

| Message / symptôme | Solution |
|---|---|
| « Connexion Google indisponible : la page est ouverte en file:// » | Ouvre l'appli depuis une adresse `https://` (GitHub Pages, §5-A) ou `http://localhost:8000` (§5-C). |
| Connexion impossible depuis `http://192.168.x.x` ou `nas.local` | Google exige HTTPS + un vrai nom de domaine : voir §5-D. |
| « Origine non autorisée » | Ajoute l'origine exacte (protocole + domaine, sans chemin) dans **Origines JavaScript autorisées** du Client ID, puis attends 1–2 minutes. |
| « Autorisation refusée / accès bloqué » | Ton compte (ou celui de la personne à qui tu partages) n'est pas dans **Utilisateurs test** (§3.5). |
| « Client ID invalide » | Vérifie qu'il se termine par `.apps.googleusercontent.com` et qu'il n'y a pas d'espace. |
| « Google refuse l'accès (403) » | L'API **Google Calendar** n'est pas activée sur le projet (§2). |
| 403 au moment d'envoyer les repas | Le **calendrier cible** n'est pas modifiable par ton compte : partage-le en « Modifier », ou remets `primary` dans Options. |
| 404 / « Calendrier introuvable » au moment d'envoyer les repas | L'**ID du calendrier cible** est erroné (le plus souvent : c'est le **nom** affiché du calendrier qui a été saisi, ex. « Repas famille »). Remets `primary`, ou colle l'**ID** copié dans Google Calendar → ⚙️ Paramètres du calendrier → « Intégrer le calendrier » (du type `xxxx@group.calendar.google.com`). |
| La fenêtre Google ne s'ouvre pas | Autorise les pop-ups pour cette page, ou désactive un bloqueur de pop-ups. |
| Statut « Déconnecté » après 1 h | Normal : reclique sur « Se connecter ». |

## 9. Partager avec un proche (conjoint, famille…)

**Partager l'appli** : envoie simplement l'URL (§5-A). Chacun l'ouvre dans son navigateur.
Pour que l'autre personne puisse **se connecter à Google Calendar avec son propre compte** : ajoute son adresse Gmail dans **Utilisateurs test** de l'écran de consentement (§3.5). Le Client ID reste le même.

**Partager les données** (catalogue, planning, liste de courses) : chaque navigateur possède son propre stockage local — voici trois méthodes, de la plus simple à la plus complète :

1. **Calendrier partagé (pour que l'autre voie les repas)** — dans Google Calendar, crée un calendrier « Repas famille », partage-le en lecture avec l'autre personne, et colle son **ID** dans Options → *Calendrier cible* (§6.3). Les repas envoyés depuis l'appli apparaissent alors aussi dans son agenda.
2. **Export / Import (pour partager l'appli et son contenu)** — Options → **💾 Sauvegarde et partage** → **Exporter mes données (.json)**, puis envoie le fichier (mail, OneDrive, NAS…). L'autre personne clique sur **Importer des données** : elle retrouve ton catalogue, tes repas, ta liste de courses et tes réglages. Le fichier ne contient **ni clé API ni Client ID**. ⚠️ L'import **remplace** ses données actuelles (une confirmation est demandée).
3. **Synchronisation en temps réel** (mêmes données au même instant sur deux appareils) : nécessite un service en ligne — non inclus dans cette version.

**Clés IA** : chacun met sa propre clé (Options → Assistant ingrédients) ; elles ne sont jamais exportées.
