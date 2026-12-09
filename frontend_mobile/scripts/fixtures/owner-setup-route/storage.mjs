export default {
  getItem: async () => null,
  setItem: async () => { throw Error('Unexpected storage write'); },
  removeItem: async () => { throw Error('Unexpected storage removal'); },
};
