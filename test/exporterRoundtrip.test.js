import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importer } from '../src/importer.js';
import { exporterContacts } from '../src/exporter.js';

const DATE = '2026-11-01';
const CHAMPS = ['nom', 'prenom', 'entreprise', 'fonction', 'email', 'telephone1', 'telephone2', 'remarque', 'categories'];
const identite = (c) => Object.fromEntries(CHAMPS.map((k) => [k, c[k]]));

const CARTES = [
    'BEGIN:VCARD', 'VERSION:4.0', 'N:Dupont\\, de;Jean;;;', 'FN:Jean Dupont',
    'ORG:Boulangerie\\; Dupont\\, Fils', 'TITLE:Gérant, associé', 'EMAIL:jean@dupont.fr',
    'TEL;PREF=1:+33 6 12 34 56 78', 'TEL:01 23 45 67 89',
    'CATEGORIES:Portiques de sécurité,Véhicules Utilitaires Légers\\, Transport',
    'NOTE:Client fidèle\\, préfère le matin; ancien rdv', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:4.0', 'N:Martin;Sophie;;;', 'TEL:06.98.76.54.32', 'END:VCARD',
    '',
].join('\r\n');

describe('export puis réimport', () => {
    it('rend des contacts identiques, sans rejet ni avertissement', async () => {
        const dossier = await mkdtemp(join(tmpdir(), 'rtpe-'));
        try {
            const source = join(dossier, 'source.vcf');
            const exporte = join(dossier, 'export.vcf');
            await writeFile(source, CARTES, 'utf8');

            const depart = await importer(source, { dateImport: DATE });
            assert.equal(depart.rapports[0].rejets.length, 0);
            const contacts = depart.stockage.lister();
            assert.equal(contacts.length, 2);

            assert.equal(await exporterContacts(contacts, exporte), 0);

            const retour = await importer(exporte, { dateImport: DATE });
            const [rapport] = retour.rapports;
            assert.equal(retour.code, 0);
            assert.deepEqual(rapport.rejets, []);
            assert.deepEqual(rapport.avertissements, []);
            assert.deepEqual(retour.stockage.lister().map(identite), contacts.map(identite));
        } finally {
            await rm(dossier, { recursive: true, force: true });
        }
    });
});
