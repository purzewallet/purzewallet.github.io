import assert from 'node:assert/strict';
import { DEFAULT_IPFS_GATEWAY, getIpfsGateways, IPFS_GATEWAYS, imageUriCandidates, normalizeIpfsGateway, preferredIpfsGateway, setPreferredIpfsGateway } from '../src/lib/nft/nftUtils';

const cid = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3j4mfpnqdkq5xqj3k4p2z5kcy';

const ipfsCandidates = imageUriCandidates(`ipfs://${cid}`);
assert.equal(ipfsCandidates[0], `https://ipfs.filebase.io/ipfs/${cid}`);
assert.equal(ipfsCandidates.length, IPFS_GATEWAYS.length);
assert.ok(ipfsCandidates.includes(`https://w3s.link/ipfs/${cid}`));

assert.equal(setPreferredIpfsGateway('https://w3s.link/ipfs/'), true);
assert.equal(preferredIpfsGateway.value, 'https://w3s.link/ipfs/');
assert.equal(imageUriCandidates(`ipfs://${cid}`)[0], `https://w3s.link/ipfs/${cid}`);

const customGateway = 'https://gateway.example.com/ipfs/';
assert.equal(normalizeIpfsGateway('https://gateway.example.com/ipfs'), customGateway);
assert.equal(normalizeIpfsGateway('http://gateway.example.com/ipfs/'), undefined);
assert.equal(normalizeIpfsGateway('https://user:pass@gateway.example.com/ipfs/'), undefined);
assert.equal(normalizeIpfsGateway('https://gateway.example.com/ipfs/?token=secret'), undefined);
assert.equal(setPreferredIpfsGateway(customGateway), true);
assert.equal(imageUriCandidates(`ipfs://${cid}`)[0], `${customGateway}${cid}`);
assert.deepEqual(getIpfsGateways(), [customGateway, ...IPFS_GATEWAYS]);
assert.equal(setPreferredIpfsGateway('https://gateway.example.com/not-ipfs/'), false);
assert.equal(imageUriCandidates(`ipfs://${cid}`)[0], `${customGateway}${cid}`);
setPreferredIpfsGateway(DEFAULT_IPFS_GATEWAY);

const gatewayCandidates = imageUriCandidates(
  `https://dweb.link/ipfs/${cid}/image.png`,
  `https://ipfs.filebase.io/ipfs/${cid}/image.png`,
);
assert.equal(gatewayCandidates[0], `https://ipfs.filebase.io/ipfs/${cid}/image.png`);
assert.equal(gatewayCandidates[1], `https://ipfs.io/ipfs/${cid}/image.png`);
assert.equal(gatewayCandidates.length, IPFS_GATEWAYS.length);
assert.ok(gatewayCandidates.includes(`https://ipfs.io/ipfs/${cid}/image.png`));

assert.deepEqual(imageUriCandidates('/ipfs/' + cid), IPFS_GATEWAYS.map((gateway) => `${gateway}${cid}`));
assert.deepEqual(imageUriCandidates('javascript:alert(1)'), []);

console.log('NFT IPFS gateway self-test passed');
