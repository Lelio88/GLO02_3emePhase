import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { commandeImporter } from '../src/commandes.js';
import { StockageTemporaire } from '../src/stockage.js';

const FICHIER = 'exemples/contacts.vcf';
const ignorer = () => {};

describe('commandeImporter', () => {
    it('lit le fichier, affiche le bilan puis demande confirmation (défaut : non)', async () => {
        const stockage = new StockageTemporaire();
        const lignes = [];
        let question;
        await commandeImporter({
            fichier: FICHIER, stockage, ecrire: (l) => lignes.push(l),
            demander: (q) => { question = q; return 'o'; },
        });
        assert.match(lignes.join('\n'), /contact\(s\) lu\(s\)/);
        assert.match(question, /\[o\/N\]/);
    });

    it('un refus vide le stockage, n\'associe aucun domaine et rend le code 3', async () => {
        const stockage = new StockageTemporaire();
        let questionnaire = 0;
        for (const reponse of ['', 'n', 'non', '   ', null]) {
            const { sortie, code } = await commandeImporter({
                fichier: FICHIER, stockage, ecrire: ignorer,
                demander: () => reponse,
                questionneur: () => { questionnaire += 1; return 'i'; }, interactif: true,
            });
            assert.equal(code, 3, `réponse ${JSON.stringify(reponse)}`);
            assert.match(sortie, /annulé/i);
            assert.equal(stockage.taille, 0);
        }
        assert.equal(questionnaire, 0);
    });

    it('une confirmation conserve les contacts et rend le code 0', async () => {
        const stockage = new StockageTemporaire();
        const { code } = await commandeImporter({
            fichier: FICHIER, stockage, ecrire: ignorer, demander: () => 'oui',
        });
        assert.equal(code, 0);
        assert.ok(stockage.taille > 0);
    });

    it('un fichier illisible ne demande aucune confirmation (code 2)', async () => {
        let questions = 0;
        const { code } = await commandeImporter({
            fichier: 'absent.vcf', stockage: new StockageTemporaire(), ecrire: ignorer,
            demander: () => { questions += 1; return 'o'; },
        });
        assert.equal(code, 2);
        assert.equal(questions, 0);
    });
});
