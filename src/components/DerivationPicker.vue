<script setup lang="ts">
// Derivation path picker shared by the Dashboard and Settings. It only reports what was
// chosen - App.vue applies the path, reloads the wallet and re-binds WalletConnect.
export type DerivationChoice = {
  value: string;
  /** Account-level path, e.g. m/44'/145'/0' (or a label for the custom entry). */
  path: string;
  /** Human-readable name of the wallet family that uses this path. */
  name: string;
  /** Set when a "missing funds" scan found a balance on this path. */
  fundsFound: boolean;
};

defineProps<{
  modelValue: string;
  choices: DerivationChoice[];
  customPath: string;
  disabled?: boolean;
  busy?: boolean;
}>();

const emit = defineEmits<{
  (event: 'select', value: string): void;
  (event: 'update:customPath', value: string): void;
  (event: 'apply-custom'): void;
}>();

function onCustomInput(event: Event) {
  emit('update:customPath', (event.target as HTMLInputElement).value);
}
</script>

<template>
  <div class="deriv-picker" role="radiogroup" aria-label="Derivation path" :aria-busy="busy ? 'true' : 'false'">
    <template v-for="choice in choices" :key="choice.value">
      <button
        type="button"
        class="deriv-option"
        :class="{ 'is-selected': modelValue === choice.value }"
        role="radio"
        :aria-checked="modelValue === choice.value"
        :disabled="disabled || busy"
        @click="emit('select', choice.value)"
      >
        <span class="deriv-radio" aria-hidden="true"></span>
        <span class="deriv-text">
          <span class="deriv-path" :class="{ mono: choice.value !== 'custom' }">{{ choice.path }}</span>
          <span class="deriv-name">{{ choice.name }}</span>
        </span>
        <span v-if="choice.fundsFound" class="deriv-tag">Funds found</span>
        <FontAwesomeIcon
          v-if="busy && modelValue === choice.value"
          :icon="['fas', 'rotate']"
          class="deriv-spin"
        />
      </button>

      <div v-if="choice.value === 'custom' && modelValue === 'custom'" class="deriv-custom">
        <input
          :value="customPath"
          :disabled="disabled || busy"
          placeholder="m/44'/145'/0'"
          autocomplete="off"
          spellcheck="false"
          aria-label="Custom derivation path"
          @input="onCustomInput"
          @change="emit('apply-custom')"
          @keydown.enter.prevent="emit('apply-custom')"
        />
        <button type="button" class="deriv-apply" :disabled="disabled || busy || !customPath.trim()" @click="emit('apply-custom')">Apply</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.deriv-picker {
  display: grid;
  gap: 6px;
}

.deriv-option {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 46px;
  padding: 8px 10px;
  border-radius: 12px;
  border: 1px solid var(--border-soft);
  background: var(--surface);
  color: var(--text);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.deriv-option:hover:not(:disabled) {
  border-color: var(--border);
}

.deriv-option:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.deriv-option:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.deriv-option.is-selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: 0 0 0 1px var(--accent-glow), 0 0 18px var(--accent-glow);
}

.deriv-radio {
  width: 16px;
  height: 16px;
  flex: 0 0 16px;
  border-radius: 50%;
  border: 2px solid var(--text-faint);
  display: grid;
  place-items: center;
}

.is-selected .deriv-radio {
  border-color: var(--accent);
}

.is-selected .deriv-radio::after {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 8px var(--accent);
}

.deriv-text {
  display: grid;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.deriv-path {
  font-size: 13px;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.deriv-path.mono {
  font-family: var(--font-mono);
  font-size: 12.5px;
}

.deriv-name {
  font-size: 11.5px;
  color: var(--text-muted);
}

.deriv-tag {
  flex: 0 0 auto;
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--success);
  background: var(--success-bg);
}

.deriv-spin {
  color: var(--accent);
  animation: deriv-spin 0.9s linear infinite;
}

@keyframes deriv-spin {
  to {
    transform: rotate(360deg);
  }
}

.deriv-custom {
  display: flex;
  gap: 6px;
}

.deriv-custom input {
  flex: 1;
  min-width: 0;
  min-height: 40px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--field-bg);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 16px;
}

.deriv-custom input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.deriv-apply {
  min-height: 40px;
  padding: 0 14px;
  border: 0;
  border-radius: 10px;
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  color: #fff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.deriv-apply:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

@media (prefers-reduced-motion: reduce) {
  .deriv-spin {
    animation: none;
  }
}
</style>
