export type AnimationName =
  | 'parry'
  | 'melee'
  | 'sleep'
  | 'zipline'
  | 'ultimate'
  | 'slide'
  | 'death';

export interface AnimationStep {
  clip: string;
  mode: 'once' | 'loop_duration' | 'once_hold';
  durationMs?: number;
}

export const IDLE_RETURN_CLIPS = {
  bindpose: 'bindpose',
  idle: 'respawn_countdown_idle',
  default: 'models/heroes_staging/haze/clips/ui_main_menu',
} as const;

export const ANIMATION_SEQUENCES: Record<AnimationName, AnimationStep[]> = {
  parry: [
    { clip: 'models/heroes_staging/haze/clips/parry', mode: 'once' },
    { clip: 'models/heroes_staging/haze/clips/parry_success', mode: 'once' },
  ],
  melee: [
    { clip: 'melee_quick_1', mode: 'once' },
    { clip: 'melee_quick_2', mode: 'once' },
  ],
  sleep: [
    { clip: 'self_sleep', mode: 'once' },
  ],
  zipline: [
    { clip: 'zipline_grab', mode: 'once' },
    { clip: 'zipline_attached_and_reeling', mode: 'loop_duration', durationMs: 3000 },
    { clip: 'zipline_detach', mode: 'once' },
  ],
  ultimate: [
    { clip: 'ability_bullet_flurry_intro', mode: 'once' },
    { clip: 'ability_bullet_flurry', mode: 'loop_duration', durationMs: 3000 },
  ],
  slide: [
    { clip: 'models/heroes_staging/haze/clips/slide_start', mode: 'once' },
    { clip: 'models/heroes_staging/haze/clips/slide_loop', mode: 'loop_duration', durationMs: 3000 },
    { clip: 'models/heroes_staging/haze/clips/slide_getup', mode: 'once' },
  ],
  death: [
    { clip: 'death_static_1', mode: 'once_hold', durationMs: 100 },
  ],
};

export const SUPPORTED_ANIMATIONS = Object.keys(ANIMATION_SEQUENCES) as AnimationName[];

export function isValidAnimation(value: string): value is AnimationName {
  return value in ANIMATION_SEQUENCES;
}
