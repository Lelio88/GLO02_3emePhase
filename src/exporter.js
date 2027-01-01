/**
 * Export de contacts au format vCard 4.0.
 *
 * Choix non évidents : les fins de ligne sont CRLF et toute ligne est pliée à
 * 75 octets au plus (RFC 6350), sans jamais couper un caractère UTF-8 ; il n'y
 * a pas de propriété REV. Le fichier est écrit en UTF-8 sans BOM.
 *
 * Invariants : exporter n'écrit que le fichier de sortie, jamais la base.
 * Codes de retour : 0 succès, 1 erreur de préparation, 2 erreur d'écriture.
 *
 * exporterContacts(contacts, chemin) écrit une carte par contact ; `contact.categories`
 * (domaines) devient la propriété CATEGORIES.
 * exporter(contact) garde l'ancien usage : export_AAAAMMJJ.vcf, un seul contact.
 */
import { writeFile } from 'node:fs/promises';

const FIN_LIGNE = '\r\n';
const LIMITE_OCTETS = 75;

/** 0612345678 → « +33 6 12 34 56 78 » ; toute autre valeur est écrite telle quelle. */
function formatTel(tel) {
    if (!/^0\d{9}$/.test(tel)) return tel;
    return `+33 ${tel[1]} ${tel.slice(2).match(/../g).join(' ')}`;
}

/** Échappe une valeur vCard : `\` et `,` toujours, `;` seulement dans un composant (N, ORG), retour ligne en `\n`. */
function echapper(valeur, { composant = false } = {}) {
    let v = String(valeur ?? '').replaceAll('\\', '\\\\').replaceAll(',', '\\,').replace(/\r?\n/g, '\\n');
    if (composant) v = v.replaceAll(';', '\\;');
    return v;
}

/** Plie une ligne logique en lignes physiques de 75 octets au plus (suite : CRLF + espace). */
export function plierLigne(ligne) {
    const physiques = [];
    let courante = '';
    let octets = 0;

    for (const caractere of ligne) {
        const taille = Buffer.byteLength(caractere);
        if (octets + taille > LIMITE_OCTETS) {
            physiques.push(courante);
            courante = ' ' + caractere;
            octets = 1 + taille;
        } else {
            courante += caractere;
            octets += taille;
        }
    }

    physiques.push(courante);
    return physiques.join(FIN_LIGNE);
}

function contactToText(contact) {
    const nomComplet = [contact.prenom, contact.nom].filter(Boolean).join(' ');
    const lignes = [
        'BEGIN:VCARD',
        'VERSION:4.0',
        `FN:${echapper(nomComplet)}`,
        `N:${echapper(contact.nom, { composant: true })};${echapper(contact.prenom, { composant: true })};;;`,
    ];
    // Les propriétés vides sont omises : « NOTE: » ou « TEL: » vides ne disent rien.
    const ajouter = (ligne, valeur) => { if (valeur) lignes.push(ligne); };
    ajouter(`ORG:${echapper(contact.entreprise, { composant: true })}`, contact.entreprise);
    ajouter(`TITLE:${echapper(contact.fonction)}`, contact.fonction);
    ajouter(`EMAIL:${contact.email}`, contact.email);
    ajouter(`TEL;PREF=1:${formatTel(contact.telephone1)}`, contact.telephone1);
    ajouter(`TEL:${formatTel(contact.telephone2)}`, contact.telephone2);
    // CATEGORIES : une valeur par domaine, séparées par une virgule (la virgule d'un nom est échappée)
    ajouter(`CATEGORIES:${(contact.categories ?? []).map((d) => echapper(d)).join(',')}`, contact.categories?.length);
    ajouter(`NOTE:${echapper(contact.remarque)}`, contact.remarque);
    lignes.push('END:VCARD');

    return lignes.map(plierLigne).join(FIN_LIGNE) + FIN_LIGNE;
}

/** Écrit une carte par contact dans `chemin`. Rend 0, 1 (contenu) ou 2 (écriture). */
export async function exporterContacts(contacts, chemin) {
    let texte;
    try {
        texte = contacts.map(contactToText).join('');
    } catch {
        return 1;
    }

    try {
        await writeFile(chemin, texte, 'utf8');
    } catch {
        return 2;
    }
    return 0;
}

export async function exporter(contact) {
    const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    return exporterContacts([contact], `export_${date}.vcf`);
}
