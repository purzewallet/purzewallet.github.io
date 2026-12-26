<script setup lang="ts">
defineProps<{
  invested: string; openOrders: string; pnl: string; tone: string;
  active: number; winning: number; losing: number; breakeven: number; best: string; worst: string;
}>();
</script>

<template>
  <section class="osum" aria-label="Portfolio summary">
    <div class="osum-top">
      <div><span>Grid invested</span><strong>{{ invested }}</strong></div>
      <div><span>Grid P/L</span><strong :class="tone">{{ pnl }}</strong></div>
    </div>
    <p title="Winning: P/L above 0. Losing: below 0. Breakeven: zero, no P/L yet, or an open limit order.">Active: {{ active }} · Winning: {{ winning }} · Losing: {{ losing }} · Breakeven: {{ breakeven }}</p>
    <p v-if="best" class="osum-ends"><span>Best: {{ best }}</span><span>Worst: {{ worst }}</span></p>
    <p v-if="openOrders">Open limit orders: {{ openOrders }}</p>
  </section>
</template>

<style scoped>
.osum { position: static; margin: 8px 0; padding: 16px; border-radius: 16px;
  background: #1a1728; color: #f5f3ff; border: 1px solid #2d2742; font-variant-numeric: tabular-nums; }
.osum-top { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 12px; overflow-wrap: anywhere; }
.osum-ends { display: flex; flex-wrap: wrap; gap: 2px 12px; }
.osum-ends span { min-width: 120px; }
.osum span { display: block; font-size: 12px; color: #c4bfd9; }
.osum strong { font-size: 18px; }
.osum p { margin: 4px 0 0; font-size: 12px; color: #c4bfd9; }
.osum .pnl-up { color: #4ade80; }
.osum .pnl-down { color: #f87171; }
</style>
