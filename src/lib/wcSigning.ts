import {
  hexToBin,
  binToHex,
  walletTemplateToCompilerBch,
  secp256k1,
  hash256,
  SigningSerializationFlag,
  generateSigningSerializationBch,
  generateTransaction,
  encodeTransaction,
  decodeTransaction,
  importWalletTemplate,
  walletTemplateP2pkhNonHd,
  type CompilationContextBch,
  type TransactionTemplate,
} from '@bitauth/libauth';
import type { WcSignTransactionRequest } from '@bch-wc2/interfaces';

type SigningKeyInfo = { privateKey: Uint8Array; pubkeyCompressed: Uint8Array };

/**
 * Single-key signing used by WalletConnect: the one wallet key is applied to every input it
 * can sign. Behaviour is unchanged; it is now a thin wrapper over the multi-key signer below.
 */
export function createSignedWcTransaction(
  wcTransactionObj: WcSignTransactionRequest,
  signingInfo: SigningKeyInfo,
  walletLockingBytecodeHex: string,
) {
  return createSignedWcTransactionWithKeys(wcTransactionObj, () => ({ ...signingInfo, lockingBytecodeHex: walletLockingBytecodeHex }));
}

/**
 * Signing with a key chosen per input (WizardConnect `inputPaths`). `keyForInput(index)` returns
 * the key for that input or undefined to leave the input completely untouched (e.g. contract
 * inputs whose unlocking bytecode is already complete). `lockingBytecodeHex` is the P2PKH locking
 * bytecode that key owns; plain P2PKH inputs are only signed when they are locked to it.
 */
export function createSignedWcTransactionWithKeys(
  wcTransactionObj: WcSignTransactionRequest,
  keyForInput: (inputIndex: number) => (SigningKeyInfo & { lockingBytecodeHex: string }) | undefined,
  // Sign P2PKH inputs with SIGHASH_UTXOS (0x61), as Cashonize does for WizardConnect.
  options: { p2pkhSighashUtxos?: boolean } = {},
) {
  const { transaction: wcTransactionItem, sourceOutputs } = wcTransactionObj;

  const walletTemplate = importWalletTemplate(walletTemplateP2pkhNonHd);
  if (typeof walletTemplate === 'string') throw new Error('Transaction template error');

  const unsignedTransaction =
    typeof wcTransactionItem === 'string' ? decodeTransaction(hexToBin(wcTransactionItem)) : wcTransactionItem;

  if (typeof unsignedTransaction === 'string') {
    throw new Error(`Transaction template error: ${unsignedTransaction}`);
  }

  const compiler = walletTemplateToCompilerBch(walletTemplate);
  const txTemplate = { ...unsignedTransaction } as TransactionTemplate<typeof compiler>;

  for (const [index, input] of txTemplate.inputs.entries()) {
    const correspondingSourceOutput = sourceOutputs[index] as (typeof sourceOutputs)[number];
    const keyInfo = keyForInput(index);
    if (!keyInfo) continue;
    const { privateKey, pubkeyCompressed, lockingBytecodeHex: walletLockingBytecodeHex } = keyInfo;

    if (correspondingSourceOutput.contract?.artifact.contractName) {
      let unlockingBytecodeHex = binToHex(correspondingSourceOutput.unlockingBytecode);
      const sigPlaceholder = '41' + binToHex(new Uint8Array(65));
      const pubkeyPlaceholder = '21' + binToHex(new Uint8Array(33));
      if (unlockingBytecodeHex.indexOf(sigPlaceholder) !== -1) {
        const hashType =
          SigningSerializationFlag.allOutputs | SigningSerializationFlag.utxos | SigningSerializationFlag.forkId;
        const context: CompilationContextBch = { inputIndex: index, sourceOutputs, transaction: unsignedTransaction };
        const signingSerializationType = new Uint8Array([hashType]);

        const coveredBytecode = correspondingSourceOutput.contract?.redeemScript;
        if (!coveredBytecode) {
          throw new Error('Not enough information provided, please include contract redeemScript');
        }
        const sighashPreimage = generateSigningSerializationBch(context, { coveredBytecode, signingSerializationType });
        const sighash = hash256(sighashPreimage);
        const signature = secp256k1.signMessageHashSchnorr(privateKey, sighash);
        if (typeof signature === 'string') {
          throw new Error(`Signature error: ${signature}`);
        }
        const sig = Uint8Array.from([...signature, hashType]);

        unlockingBytecodeHex = unlockingBytecodeHex.replace(sigPlaceholder, '41' + binToHex(sig));
      }
      if (unlockingBytecodeHex.indexOf(pubkeyPlaceholder) !== -1) {
        unlockingBytecodeHex = unlockingBytecodeHex.replace(pubkeyPlaceholder, '21' + binToHex(pubkeyCompressed));
      }

      input.unlockingBytecode = hexToBin(unlockingBytecodeHex);
    } else {
      const inputLockingBytecodeHex = binToHex(correspondingSourceOutput.lockingBytecode);
      if (!correspondingSourceOutput.unlockingBytecode?.length && inputLockingBytecodeHex === walletLockingBytecodeHex) {
        if (options.p2pkhSighashUtxos) {
          const hashType =
            SigningSerializationFlag.allOutputs | SigningSerializationFlag.utxos | SigningSerializationFlag.forkId;
          const context: CompilationContextBch = { inputIndex: index, sourceOutputs, transaction: unsignedTransaction };
          const preimage = generateSigningSerializationBch(context, {
            coveredBytecode: correspondingSourceOutput.lockingBytecode,
            signingSerializationType: new Uint8Array([hashType]),
          });
          const signature = secp256k1.signMessageHashSchnorr(privateKey, hash256(preimage));
          if (typeof signature === 'string') throw new Error(`Signature error: ${signature}`);
          // <65-byte signature> <33-byte public key>
          input.unlockingBytecode = Uint8Array.from([0x41, ...signature, hashType, 0x21, ...pubkeyCompressed]);
          continue;
        }
        input.unlockingBytecode = {
          compiler,
          data: {
            keys: { privateKeys: { key: privateKey } },
          },
          valueSatoshis: correspondingSourceOutput.valueSatoshis,
          token: correspondingSourceOutput.token,
          script: 'unlock',
        };
      }
    }
  }

  const generated = generateTransaction(txTemplate);
  if (!generated.success) {
    throw new Error(JSON.stringify(generated, null, 2));
  }

  return encodeTransaction(generated.transaction);
}
