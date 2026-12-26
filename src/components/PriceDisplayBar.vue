<script setup lang="ts">
// One slim line for how prices are shown in Limit orders & grids: unit (USD / BCH) and decimal places.
// Display only: it never changes what is traded. Both choices are remembered by the parent.
import type { PriceDecimals } from '../lib/format/compactNumber';

defineProps<{ unit: 'usd' | 'bch'; decimals: PriceDecimals }>();
defineEmits<{
  'update:unit': [unit: 'usd' | 'bch'];
  'update:decimals': [decimals: PriceDecimals];
}>();

const UNITS: Array<{ value: 'usd' | 'bch'; label: string }> = [
  { value: 'usd', label: 'USD' },
  { value: 'bch', label: 'BCH' },
];
const DECIMALS: Array<{ value: PriceDecimals; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 2, label: '2' },
  { value: 4, label: '4' },
  { value: 8, label: '8' },
];
</script>

<template>
  <div class="price-display-bar">
    <div class="seg price-display-seg" role="group" aria-label="Show prices in">
      <button v-for="option in UNITS" :key="option.value" type="button" class="seg-btn" :class="{ active: unit === option.value }" :aria-pressed="unit === option.value" @click="$emit('update:unit', option.value)">{{ option.label }}</button>
    </div>
    <div class="price-display-group">
      <span class="price-display-label">Decimals</span>
      <select class="price-decimals" aria-label="Price decimal places" :value="String(decimals)" @change="$emit('update:decimals', DECIMALS.find((o) => String(o.value) === ($event.target as HTMLSelectElement).value)!.value)">
        <option v-for="option in DECIMALS" :key="String(option.value)" :value="String(option.value)">{{ option.label }}</option>
      </select>
    </div>
  </div>
</template>
