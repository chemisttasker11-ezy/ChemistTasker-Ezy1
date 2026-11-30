const {register} = require('./catalogue-proposals-harness.cjs');
register(require('node:test'), require('node:assert/strict'), 'native', require('typescript'));
