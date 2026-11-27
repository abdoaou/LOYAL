export const motionConfig = {
  stamp: {
    duration: 0.55,
    ease: [0.34, 1.56, 0.64, 1] as const,
    scale: 1.12,
    rotate: 2,
  },
  ripple: { duration: 0.6 },
  count: { duration: 1.1, bounce: 0.35 },
  float: { distance: 5, duration: 4.8 },
  magnetic: { distance: 12 },
  reveal: { amount: 0.25 },
  stagger: 0.08,
  navbarShadowAt: 20,
} as const;
