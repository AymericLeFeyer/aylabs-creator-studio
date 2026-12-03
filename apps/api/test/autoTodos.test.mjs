import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTO_TODO_SIGNALS,
  matchesSignal,
  postDraftSignals,
  productionSignals,
} from '../src/domain/production/services/autoTodos.ts';

const signalsOf = (label, id = 'x') =>
  AUTO_TODO_SIGNALS.filter((signal) => matchesSignal({ id, label }, signal));

test('les libellés du référentiel réel trouvent leur signal, et un seul', () => {
  assert.deepEqual(signalsOf('Titre définitif'), ['title']);
  assert.deepEqual(signalsOf('Description et liens'), ['description']);
  assert.deepEqual(signalsOf('Tags et chapitres'), ['tags']);
  assert.deepEqual(signalsOf('Mentions sponsor vérifiées'), ['sponsorMention']);
  assert.deepEqual(signalsOf('Programmation de la vidéo'), ['scheduled']);
  assert.deepEqual(signalsOf('Script rédigé'), ['script']);
  assert.deepEqual(signalsOf('Préparer les plans'), ['shotAngles']);
  assert.deepEqual(signalsOf('CTAs'), ['cta']);
  assert.deepEqual(signalsOf('Teaser de la vidéo'), ['teaser']);
  assert.deepEqual(signalsOf('Insert du produit en short'), ['productInsert']);
  assert.deepEqual(signalsOf("Extraits en réels d'essai"), ['trialReel']);
  assert.deepEqual(signalsOf('Extraits en réels d’essai'), ['trialReel']);
  // Ce que rien ne permet de constater reste à cocher à la main.
  for (const label of [
    'Validation du script par la marque ?',
    'Vidéo sur AyLabs.FR',
    'Commentaire épinglé avec le lien',
    'CTA Abonnements',
    'Story Insta',
    'Hook',
  ]) {
    assert.deepEqual(signalsOf(label), [], label);
  }
});

const base = {
  title: 'Titre de travail',
  format: 'video',
  videoId: null,
  script: '',
  publishTitle: '',
  publishDescription: '',
  publishHashtags: '',
  publishTags: '',
  paidPromotion: null,
};

test('un signal naît d’une transition, pas d’un état', () => {
  assert.deepEqual(
    productionSignals(base, { ...base, publishTitle: 'Titre de travail', paidPromotion: false }),
    ['sponsorMention'],
  );
  assert.deepEqual(
    productionSignals(base, {
      ...base,
      publishTitle: 'Un vrai titre',
      publishDescription: 'Liens',
      publishHashtags: '#x',
    }),
    ['title', 'description', 'tags'],
  );
  const filled = { ...base, publishDescription: 'Liens' };
  assert.deepEqual(productionSignals(filled, { ...filled, publishDescription: 'Autre' }), []);
  assert.deepEqual(productionSignals(base, { ...base, videoId: 'v1' }), ['scheduled']);
  const words = (n) => `<p>${'mot '.repeat(n)}</p>`;
  assert.deepEqual(productionSignals(base, { ...base, script: words(260) }), ['script']);
  assert.deepEqual(productionSignals(base, { ...base, script: words(100) }), []);
  const short = { ...base, format: 'short' };
  assert.deepEqual(productionSignals(short, { ...short, script: words(45) }), ['script']);
  assert.deepEqual(
    productionSignals(base, {
      ...base,
      script:
        '<p><span data-shot-angle="a">x</span></p><div data-preset-label="Appel à l’action de fin"><p>y</p></div>',
    }),
    ['shotAngles', 'cta'],
  );
});

test('une publication tirée d’une vidéo coche son type', () => {
  assert.deepEqual(postDraftSignals('Teaser vidéo — X', 'youtube', false), ['teaser']);
  assert.deepEqual(postDraftSignals('Insert produit — X', 'instagram', true), [
    'productInsert',
    'trialReel',
  ]);
  assert.deepEqual(postDraftSignals('Mon short', 'youtube', true), []);
});
