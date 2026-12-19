const test = require('node:test');
const assert = require('node:assert/strict');
const { getSpiciLibraryContext } = require('../src/agent/spiciLibrary');

test('1. spiciLibrary matches normalized typos/transliterations and supports optional adaptive fields', () => {
  const mockBundle = {
    ancient: [
      {
        id: 'ANC-1',
        source: 'Patanjali Yoga Sutras 1.2',
        english: 'Yoga is the stilling of the fluctuations of the mind.',
        tags: ['meditation', 'dhyana', 'mind'],
        evidenceLevel: 'SUPPORTED',
        ancientInsight: 'Chitta vritti nirodha calms mental restlessness.',
        modernScience: 'fMRI studies show reduced default mode network activity.',
        criticalValidation: 'Requires consistent practice; not a medical cure.',
        sources: ['https://pubmed.ncbi.nlm.nih.gov/12345678/']
      }
    ],
    science: [
      {
        id: 'SCI-1',
        title: 'Meditation and Cortisol Reduction',
        summary: 'Mindfulness meditation lowers cortisol levels.',
        tags: ['meditation', 'cortisol']
      }
    ],
    links: []
  };

  const ctx = getSpiciLibraryContext('how does meditaion dhyanam calm the mind?', {
    adaptiveMode: 'SPICI_CORE',
    bundleOverride: mockBundle
  });

  assert.ok(ctx.includes('SPICI Library Verified Records:'));
  assert.ok(ctx.includes('[ANC-1]'));
  assert.ok(ctx.includes('EvidenceLevel: SUPPORTED'));
  assert.ok(ctx.includes('VerifiedURLs: https://pubmed.ncbi.nlm.nih.gov/12345678/'));
  assert.ok(ctx.includes('AncientInsight: Chitta vritti nirodha'));
  assert.ok(ctx.includes('ModernScience: fMRI studies show'));
  assert.ok(ctx.includes('CriticalValidation: Requires consistent practice'));
  assert.ok(ctx.includes('[SCI-1]'));
});

test('2. spiciLibrary returns empty string for CASUAL/GENERAL modes and unrelated queries', () => {
  const mockBundle = {
    ancient: [
      {
        id: 'ANC-1',
        source: 'Rigveda',
        english: 'Meditation and cosmic order.',
        tags: ['meditation', 'cosmos']
      }
    ],
    science: [],
    links: []
  };

  assert.equal(
    getSpiciLibraryContext('meditation cosmos', { adaptiveMode: 'CASUAL', bundleOverride: mockBundle }),
    ''
  );
  assert.equal(
    getSpiciLibraryContext('meditation cosmos', { adaptiveMode: 'GENERAL', bundleOverride: mockBundle }),
    ''
  );
  assert.equal(
    getSpiciLibraryContext('hello how are you doing today', { adaptiveMode: 'SPICI_CORE', bundleOverride: mockBundle }),
    ''
  );
});
