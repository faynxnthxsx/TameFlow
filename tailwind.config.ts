import type { Config } from 'tailwindcss'

const withAlpha = (cssVar: string) =>
  `color-mix(in srgb, var(${cssVar}) calc(<alpha-value> * 100%), transparent)`

export default <Partial<Config>>{
  content: [
    './app/**/*.{vue,js,ts}',
    './i18n/**/*.json'
  ],
  theme: {
    extend: {
      borderColor: {
        DEFAULT: 'var(--tf-color-border)'
      },
      colors: {
        bg: withAlpha('--tf-color-bg'),
        surface: withAlpha('--tf-color-surface'),
        'surface-alt': withAlpha('--tf-color-surface-alt'),
        border: withAlpha('--tf-color-border'),
        text: withAlpha('--tf-color-text'),
        'text-muted': withAlpha('--tf-color-text-muted'),
        'text-inverse': withAlpha('--tf-color-text-inverse'),
        primary: {
          DEFAULT: withAlpha('--tf-color-primary'),
          hover: withAlpha('--tf-color-primary-hover'),
          fg: withAlpha('--tf-color-primary-fg')
        },
        'brand-accent': withAlpha('--tf-color-brand-accent'),
        secondary: withAlpha('--tf-color-secondary'),
        success: withAlpha('--tf-color-success'),
        warning: withAlpha('--tf-color-warning'),
        danger: withAlpha('--tf-color-danger'),
        info: withAlpha('--tf-color-info'),
        'priority-low': withAlpha('--tf-color-priority-low'),
        'priority-medium': withAlpha('--tf-color-priority-medium'),
        'priority-high': withAlpha('--tf-color-priority-high'),
        'priority-critical': withAlpha('--tf-color-priority-critical'),
        'navbar-bg': withAlpha('--tf-color-navbar-bg'),
        'sidebar-bg': withAlpha('--tf-color-sidebar-bg'),
        'sidebar-text': withAlpha('--tf-color-sidebar-text'),
        'sidebar-text-active': withAlpha('--tf-color-sidebar-text-active')
      },
      boxShadow: {
        card: 'var(--tf-shadow-card)',
        modal: 'var(--tf-shadow-modal)',
        glow: 'var(--tf-shadow-glow)'
      }
    }
  }
}
