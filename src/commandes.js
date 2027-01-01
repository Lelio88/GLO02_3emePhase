import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { importer, formaterBilan } from './importer.js';
import { associerDomaines, formaterRecapitulatif } from './domaines/associerDomaines.js';
import { ErreurDonnees, ErreurUsage } from './erreurs.js';
import { resoudreDomaines, trouverDomaine, domainesDe } from './domaines/domaines.js';
import { regrouperParProspect } from './historique/suivi.js';
import { trierFichesDoublon } from './doublons.js';
import { exporterContacts } from './exporter.js';
import { consulterSuivi, formaterSuivi } from './historique/suivi.js';
import { construireChronologie, formaterChronologie, lireDateCLI } from './historique/chronologie.js';

async function fichiersBP(dossier) {
    const fichiers = [];
    for (const e of await readdir(dossier, { withFileTypes: true })) {
        const chemin = join(dossier, e.name);
        if (e.isDirectory()) fichiers.push(...await fichiersBP(chemin));
        else if (/^prosp_\d+\.bp$/i.test(e.name)) fichiers.push(chemin);
    }
    return fichiers;
}

/** Chargement provisoire de la base : à remplacer par celui de F-05 s'il existe. */
export async function chargerFichesBase(base = './BaseProspect') {
    let fichiers;
    try { fichiers = (await fichiersBP(base)).sort(); }
    catch { throw new ErreurDonnees(`Répertoire de base absent ou illisible : ${base}`); }
    const { stockage } = await importer(fichiers);
    return stockage.lister();
}

export async function commandeSuivi({ base, courriel }) {
    const fiches = await chargerFichesBase(base);
    return { sortie: formaterSuivi(consulterSuivi(fiches, courriel)), code: 0 };
}

export async function commandeChronologie({ base, prospect, domaine, du, au }) {
    const domaines = resoudreDomaines(domaine);
    const filtres = {
        prospects: [].concat(prospect ?? []),
        domaines,
        du: du ? lireDateCLI(du, '--du') : null,
        au: au ? lireDateCLI(au, '--au') : null,
    };
    const fiches = await chargerFichesBase(base);
    return { sortie: formaterChronologie(construireChronologie(fiches, filtres)), code: 0 };
}

const CODE_ANNULATION = 3;

/** Confirmation : seule une réponse positive explicite compte, vide ou autre = non. */
const estConfirme = (reponse) => /^(o|oui|y|yes)$/i.test(String(reponse ?? '').trim());

/**
 * Importe `fichier` dans `stockage`, affiche le bilan, puis demande confirmation (défaut : non).
 * Un refus vide le stockage et rend le code 3 ; rien n'est conservé ni rattaché à un domaine.
 * `demander`, `questionneur`, `interactif` et `ecrire` sont injectés (saisie et affichage).
 */
export async function commandeImporter({ fichier, domaine, stockage, demander, questionneur = null, interactif = false, ecrire = console.log }) {
    const { rapports, code } = await importer(fichier, { stockage });
    ecrire(formaterBilan(rapports));
    if (code !== 0) return { sortie: 'Aucun contact importé.', code };

    if (!estConfirme(demander('Confirmer l\'import ? [o/N] '))) {
        stockage.transmettre();
        return { sortie: 'Import annulé : aucun contact conservé.', code: CODE_ANNULATION };
    }

    const { ignores, recap } = await associerDomaines(stockage.lister(), {
        domaines: resoudreDomaines(domaine),
        demander: interactif ? questionneur : null,
    });
    return { sortie: formaterRecapitulatif(recap, ignores), code };
}
const APERCU_NOMS = 3;

/** Pour l'export, un domaine inexistant est une erreur de données (code 2) : le message liste les domaines valides. */
function resoudrePourExport(domaine) {
    try {
        return resoudreDomaines(domaine);
    } catch (e) {
        if (e instanceof ErreurUsage) throw new ErreurDonnees(e.message);
        throw e;
    }
}

/**
 * Exporte les prospects des domaines demandés : aperçu, confirmation (refus par
 * défaut), écriture, bilan. Une seule carte par prospect. La base n'est pas modifiée.
 * `demander` et `ecrire` sont injectés (saisie et affichage) ; `fiches` évite de relire la base.
 */
export async function commandeExporter({ base, domaine, sortie, demander, ecrire = console.log, fiches }) {
    if (!domaine?.length) throw new ErreurUsage('Option --domaine requise : indiquer le domaine à exporter.');
    if (!sortie) throw new ErreurUsage('Option --sortie requise : indiquer le fichier .vcf à écrire.');
    const domaines = resoudrePourExport(domaine);

    const toutes = fiches ?? await chargerFichesBase(base);
    const choisies = toutes.filter((f) => domainesDe(f).some((d) => trouverDomaine(d) && domaines.includes(trouverDomaine(d))));
    const cartes = [...regrouperParProspect(choisies).values()].map((groupe) => ({
        ...trierFichesDoublon(groupe)[0],
        categories: domaines.filter((d) => groupe.some((f) => domainesDe(f).some((x) => trouverDomaine(x) === d))),
    }));

    if (!cartes.length) {
        throw new ErreurUsage(`Aucun contact pour les filtres sélectionnés : ${domaines.map((d) => `« ${d} »`).join(', ')}. Aucun fichier écrit.`);
    }

    const noms = cartes.slice(0, APERCU_NOMS).map((c) => `${c.prenom} ${c.nom}`.trim());
    const suite = cartes.length > APERCU_NOMS ? ', …' : '';
    ecrire(`${cartes.length} carte(s) à exporter vers ${sortie} : ${noms.join(', ')}${suite}`);

    if (!estConfirme(demander('Confirmer l\'export ? [o/N] '))) {
        return { sortie: 'Export annulé : aucun fichier écrit.', code: CODE_ANNULATION };
    }

    const code = await exporterContacts(cartes, sortie);
    if (code !== 0) throw new ErreurDonnees(`Écriture impossible : ${sortie}`);
    return { sortie: `Export terminé : ${cartes.length} carte(s) écrite(s) dans ${sortie}`, code: 0 };
}

/** Affiche le résultat ou l'erreur et positionne le code de retour (5.1) */
export async function executer(commande) {
    try {
        const { sortie, code } = await commande();
        console.log(sortie);
        process.exitCode = code;
    } catch (e) {
        if (!(e instanceof ErreurUsage || e instanceof ErreurDonnees)) throw e;
        console.error(e.message);
        process.exitCode = e.code;
    }
}