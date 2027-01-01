import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exporterContacts, plierLigne } from '../src/exporter.js';
import { lireVcard } from '../src/vcardParser.js';
import { commandeExporter } from '../src/commandes.js';
import { ErreurUsage, ErreurDonnees } from '../src/erreurs.js';

const DOMAINE = 'Portiques de sécurité';

const fiche = (extra = {}) => ({
    domaine: DOMAINE, nom: 'Parc', prenom: 'Marie', entreprise: 'OpenClose', fonction: 'Responsable',
    email: 'marie.parc@direct.com.uk', telephone1: '0998099877', telephone2: '0612000033',
    remarque: 'RAS', ...extra,
});

const existe = (chemin) => access(chemin).then(() => true, () => false);

describe('plierLigne', () => {
    it('laisse intacte une ligne de 75 octets ou moins', () => {
        assert.equal(plierLigne('a'.repeat(75)), 'a'.repeat(75));
    });

    it('plie au-delà de 75 octets, sans couper un caractère UTF-8', () => {
        const physiques = plierLigne('NOTE:' + 'é'.repeat(100)).split('\r\n');
        assert.ok(physiques.length > 1);
        for (const [i, p] of physiques.entries()) {
            assert.ok(Buffer.byteLength(p) <= 75, `ligne ${i} : ${Buffer.byteLength(p)} octets`);
            if (i > 0) assert.ok(p.startsWith(' '));
        }
        assert.equal(physiques.map((p, i) => (i ? p.slice(1) : p)).join(''), 'NOTE:' + 'é'.repeat(100));
    });
});

describe('exporterContacts', () => {
    let dossier;
    beforeEach(async () => { dossier = await mkdtemp(join(tmpdir(), 'rtpe-')); });
    afterEach(() => rm(dossier, { recursive: true, force: true }));

    it('écrit une carte par contact, en CRLF, VERSION:4.0, sans REV, lignes ≤ 75 octets', async () => {
        const chemin = join(dossier, 'out.vcf');
        const long = fiche({ nom: 'Autre', remarque: 'très long '.repeat(30) });
        assert.equal(await exporterContacts([fiche(), long], chemin), 0);

        const texte = await readFile(chemin, 'utf8');
        assert.equal(texte.match(/BEGIN:VCARD/g).length, 2);
        assert.equal(texte.match(/VERSION:4\.0/g).length, 2);
        assert.ok(!/^REV/m.test(texte));
        assert.ok(!/(?<!\r)\n/.test(texte), 'tous les sauts de ligne sont CRLF');
        for (const ligne of texte.split('\r\n')) assert.ok(Buffer.byteLength(ligne) <= 75, ligne);
    });

    it('rend 2 quand le fichier ne peut pas être écrit', async () => {
        assert.equal(await exporterContacts([fiche()], join(dossier, 'absent', 'out.vcf')), 2);
    });
});

describe('commandeExporter', () => {
    let dossier;
    let sortie;
    const base = 'data_SujetB';
    const oui = () => 'o';
    const sansAffichage = () => {};

    beforeEach(async () => {
        dossier = await mkdtemp(join(tmpdir(), 'rtpe-'));
        sortie = join(dossier, 'export_test.vcf');
    });
    afterEach(() => rm(dossier, { recursive: true, force: true }));

    it('exige --domaine et --sortie (code 1)', async () => {
        await assert.rejects(commandeExporter({ base, sortie, demander: oui }), (e) => e instanceof ErreurUsage && /--domaine/.test(e.message));
        await assert.rejects(commandeExporter({ base, domaine: DOMAINE, demander: oui }), (e) => e instanceof ErreurUsage && /--sortie/.test(e.message));
    });

    it('affiche un aperçu (nombre et trois premiers noms), confirme, écrit et fait le bilan', async () => {
        const lignes = [];
        let question;
        const { sortie: bilan, code } = await commandeExporter({
            base, domaine: DOMAINE, sortie,
            demander: (q) => { question = q; return 'o'; },
            ecrire: (l) => lignes.push(l),
        });

        assert.equal(code, 0);
        const apercu = lignes.join('\n');
        assert.match(apercu, /\d+ carte\(s\)/);
        assert.match(apercu, /Parc/);
        assert.ok(question, 'une confirmation est demandée');
        assert.match(bilan, /export_test\.vcf/);
        assert.ok(await existe(sortie));
    });

    it('produit une seule carte par prospect même avec plusieurs fiches', async () => {
        const { code } = await commandeExporter({
            base, domaine: DOMAINE, sortie, demander: oui, ecrire: sansAffichage,
            fiches: [fiche({ remarque: 'ancienne' }), fiche({ remarque: 'récente' }), fiche({ nom: 'Duchemin', email: 'd@staps.eu' })],
        });
        assert.equal(code, 0);
        const texte = await readFile(sortie, 'utf8');
        assert.equal(texte.match(/BEGIN:VCARD/g).length, 2);
    });

    it('un prospect présent dans deux domaines donne une carte avec CATEGORIES des deux domaines', async () => {
        const { code } = await commandeExporter({
            base, domaine: [DOMAINE, 'Boissons et fontaine à eau'], sortie, demander: oui, ecrire: sansAffichage,
            fiches: [
                fiche({ domaine: DOMAINE }),
                fiche({ domaine: 'Boissons et fontaine à eau' }),
                fiche({ nom: 'Seul', email: 's@x.fr', domaine: 'Boissons et fontaine à eau' }),
                fiche({ nom: 'Hors', email: 'h@x.fr', domaine: 'Transport (fret et express)' }),
            ],
        });
        assert.equal(code, 0);
        const texte = await readFile(sortie, 'utf8');
        assert.equal(texte.match(/BEGIN:VCARD/g).length, 2);
        assert.match(texte, /^CATEGORIES:Portiques de sécurité,Boissons et fontaine à eau\r$/m);
        assert.match(texte, /^CATEGORIES:Boissons et fontaine à eau\r$/m);
    });

    it('échappe la virgule d\'un nom de domaine et se relit à l\'import', async () => {
        const vehicules = 'Véhicules Utilitaires Légers, Transport';
        await commandeExporter({
            base, domaine: vehicules, sortie, demander: oui, ecrire: sansAffichage,
            fiches: [fiche({ domaine: vehicules })],
        });
        const texte = await readFile(sortie, 'utf8');
        assert.match(texte, /^CATEGORIES:Véhicules Utilitaires Légers\\, Transport\r$/m);
        const { contacts } = lireVcard(texte);
        assert.deepEqual(contacts[0].categories, [vehicules]);
    });

    it('ne conserve que le domaine demandé', async () => {
        await commandeExporter({
            base, domaine: DOMAINE, sortie, demander: oui, ecrire: sansAffichage,
            fiches: [fiche(), fiche({ nom: 'Ailleurs', email: 'x@y.fr', domaine: 'Transport (fret et express)' })],
        });
        const texte = await readFile(sortie, 'utf8');
        assert.equal(texte.match(/BEGIN:VCARD/g).length, 1);
        assert.ok(!texte.includes('Ailleurs'));
    });

    it('un refus (réponse vide) n\'écrit rien et rend le code 3', async () => {
        const { code } = await commandeExporter({ base, domaine: DOMAINE, sortie, demander: () => '', ecrire: sansAffichage });
        assert.equal(code, 3);
        assert.equal(await existe(sortie), false);
    });

    it('une sélection vide n\'écrit rien, ne demande rien et rend le code 1 avec un message explicite', async () => {
        let questions = 0;
        await assert.rejects(
            commandeExporter({
                base, domaine: 'Comptabilité et gestion', sortie, ecrire: sansAffichage,
                demander: () => { questions += 1; return 'o'; },
                fiches: [fiche()],
            }),
            (e) => e instanceof ErreurUsage && e.code === 1 && /aucun contact/i.test(e.message) && e.message.includes('Comptabilité et gestion'),
        );
        assert.equal(questions, 0);
        assert.equal(await existe(sortie), false);
    });

    it('un domaine inconnu est refusé avec la liste valide, sans question ni fichier (code 2)', async () => {
        let questions = 0;
        await assert.rejects(
            commandeExporter({ base, domaine: 'Inconnu', sortie, demander: () => { questions += 1; return 'o'; } }),
            (e) => e instanceof ErreurDonnees && e.code === 2 && e.message.includes('Inconnu') && e.message.includes('Portiques de sécurité'),
        );
        assert.equal(questions, 0);
        assert.equal(await existe(sortie), false);
    });
});
