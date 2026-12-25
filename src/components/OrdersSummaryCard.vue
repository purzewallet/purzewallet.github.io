<script setup lang="ts">
defineProps<{
  invested: string; openOrders: string; pnl: string; tone: string;
  active: number; winning: number; losing: number; best: string; worst: string;
}>();
</script>

<template>
  <section class="osum" aria-label="Portfolio summary">
    <div class="osum-top">
      <div><span>Grid invested</span><strong>{{ invested }}</strong></div>
      <div><span>Grid P/L</span><strong :class="tone">{{ pnl }}</strong></div>
    </div>
    <p>Active: {{ active }} · Winning: {{ winning }} · Losing: {{ losing }}</p>
    <p v-if="best" class="osum-ends"><span>Best: {{ best }}</span><span>Worst: {{ worst }}</span></p>
    <p v-if="openOrders">Open orders: {{ openOrders }}</p>
  </section>
</template>

<style scoped>
.osum { position: sticky; top: 0; z-index: 5; margin: 8px 0; padding: 10px 12px; border-radius: 14px;
  background: #1a1728; color: #f5f3ff; border: 1px solid rgba(168, 85, 247, 0.35); font-variant-numeric: tabular-nums; }
.osum-top { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 12px; overflow-wrap: anywhere; }
.osum-ends { display: flex; flex-wrap: wrap; gap: 2px 12px; }
.osum-ends span { min-width: 120px; }
.osum span { display: block; font-size: 12px; color: #c4bfd9; }
.osum strong { font-size: 18px; }
.osum p { margin: 4px 0 0; font-size: 12px; color: #c4bfd9; }
.osum .pnl-up { color: #4ade80; }
.osum .pnl-down { color: #f87171; }
</style>
