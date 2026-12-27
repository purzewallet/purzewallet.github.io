const browserCrypto = {
  randomBytes(length: number): Uint8Array {
    const crypto = globalThis.crypto;
    if (!crypto?.getRandomValues) {
      throw new Error('Secure random number generation is unavailable in this browser');
    }
    return crypto.getRandomValues(new Uint8Array(length));
  },
};

export default browserCrypto;
