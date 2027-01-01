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

function formatTel(tel) {
    let tempText = `+33 ${tel.slice(1,2)}`;
    let textLeft = tel.slice(2);
    for (let i = 1; i < tel.length; i+=2) {
        tempText += " ";
        tempText += textLeft.slice(0, 2);
        textLeft = textLeft.slice(2);
    }
    return tempText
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

/** Échappe une valeur d'une liste vCard : la virgule sépare les valeurs. */
const echapperValeur = (v) => String(v).replaceAll('\\', '\\\\').replaceAll(',', '\\,');

function contactToText(contact) {
    const lignes = [
        'BEGIN:VCARD',
        'VERSION:4.0',
        `FN:${contact.prenom} ${contact.nom}`,
        `N:${contact.nom};${contact.prenom};;;`,
        `ORG:${contact.entreprise}`,
        `TITLE:${contact.fonction}`,
        `EMAIL:${contact.email}`,
        `TEL;PREF=1:${formatTel(contact.telephone1)}`,
    ];
    if (contact.telephone2) lignes.push(`TEL:${formatTel(contact.telephone2)}`);
    if (contact.categories?.length) lignes.push(`CATEGORIES:${contact.categories.map(echapperValeur).join(',')}`);
    lignes.push(`NOTE:${contact.remarque}`, 'END:VCARD');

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
