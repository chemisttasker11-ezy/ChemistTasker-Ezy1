import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import ts from 'typescript';

const {register} = createRequire(import.meta.url)('../../../../frontend_mobile/scripts/catalogue-proposals-harness.cjs');
register(test, assert, 'web', ts);
