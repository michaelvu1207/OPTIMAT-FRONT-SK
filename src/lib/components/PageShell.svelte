<script lang="ts">
  // @ts-nocheck
  import { t } from '$lib/riderLanguage';
  import { onMount } from 'svelte';
  import { push } from 'svelte-spa-router';
  import { Button } from '$lib/components/ui/button';
  import { Separator } from '$lib/components/ui/separator';

  export let title = '';
  export let description: string | null = null;
  export let backHref: string | null = null;
  export let fullWidth = false;
  export let appMode = false; // Desktop app mode - edge-to-edge, no margins
  export let fitMobileViewport = false;

  let mobileViewportHeight: number | null = null;
  let mobileViewportTop = 0;

  onMount(() => {
    if (!fitMobileViewport) return;
    const viewport = window.visualViewport;
    const updateViewportHeight = () => {
      // Pinch zoom should magnify the page rather than resize its layout.
      if (viewport && viewport.scale !== 1) return;
      mobileViewportHeight = viewport?.height ?? window.innerHeight;
      // iOS can pan the visual viewport when focusing an input. Follow its
      // origin as well as its height so the chat stays above the keyboard.
      mobileViewportTop = viewport?.offsetTop ?? 0;
    };
    updateViewportHeight();
    viewport?.addEventListener('resize', updateViewportHeight);
    viewport?.addEventListener('scroll', updateViewportHeight);
    window.addEventListener('resize', updateViewportHeight);
    return () => {
      viewport?.removeEventListener('resize', updateViewportHeight);
      viewport?.removeEventListener('scroll', updateViewportHeight);
      window.removeEventListener('resize', updateViewportHeight);
    };
  });

	  const defaultNavItems = [
	    { label: 'Service Map', href: '/providers-info' },
	    { label: 'What is OPTIMAT', href: '/what-is-optimat' },
	  ];

	  const brandOptions = [
	    { label: 'OPTIMAT', href: '/' },
	    { label: 'OPTIMAT Provider', href: '/provider-portal' },
	    { label: 'Service Dashboard', href: '/provider-portal/universal-service-dashboard' }
	  ];
	  const developerResourceOptions = [
	    { label: 'Architecture', href: '/architecture' },
	    { label: 'API Docs', href: '/api-docs' },
	    { label: 'Beta Signup', href: '/beta-signup' }
	  ];

	  export let navItems = defaultNavItems;

	  let currentPath = '/';
	  let brandOpen = false;
	  let brandMenuRef;
	  $: showFindTrip = !(currentPath.startsWith('/provider-portal') || currentPath === '/staff');

	  onMount(() => {
	    currentPath = window.location.hash.replace('#', '') || '/';
	    // Listen for hash changes
	    const handleHashChange = () => {
	      currentPath = window.location.hash.replace('#', '') || '/';
	    };
	    window.addEventListener('hashchange', handleHashChange);
	    const handleWindowClick = (event) => {
	      if (brandOpen && brandMenuRef && !brandMenuRef.contains(event.target)) {
	        brandOpen = false;
	      }
	    };
	    window.addEventListener('click', handleWindowClick);
	    return () => {
	      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('click', handleWindowClick);
    };
  });

	  function navigate(href: string) {
	    push(href);
	    currentPath = href;
	    brandOpen = false;
	  }

	  function toggleBrandMenu() {
	    brandOpen = !brandOpen;
	  }

	  function handleBrandSelect(href: string) {
	    navigate(href);
	  }
</script>

<div
  class="page-shell h-screen w-screen bg-background text-foreground flex flex-col"
  class:fit-mobile-viewport={fitMobileViewport}
  style:--mobile-viewport-top={`${mobileViewportTop}px`}
  style:--mobile-viewport-height={mobileViewportHeight === null ? undefined : `${mobileViewportHeight}px`}
>
  <!-- Compact header bar - desktop app style -->
  <header class="app-header relative z-[1200] flex-shrink-0 h-10 border-b border-border/60 bg-card flex items-center px-2 gap-1">
    <!-- Logo/brand -->
    <div class="relative" bind:this={brandMenuRef}>
      <button
        class="brand-button flex items-center gap-1.5 px-2 py-1 rounded hover:bg-muted transition text-sm font-semibold"
        aria-haspopup="menu"
        aria-expanded={brandOpen}
        on:click|stopPropagation={toggleBrandMenu}
      >
        <span class="text-primary">◆</span>
        <span class="brand-label">OPTIMAT</span>
        <svg class="h-3 w-3 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {#if brandOpen}
        <div class="absolute start-0 top-full z-[1300] mt-1 w-56 overflow-hidden rounded-md border border-border/70 bg-card shadow-lg">
          {#each brandOptions as option}
            <button
              class={`flex w-full items-center justify-between px-3 py-2 text-xs transition
                ${currentPath === option.href ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted/70'}`}
              on:click={() => handleBrandSelect(option.href)}
            >
              <span>{option.label}</span>
              {#if currentPath === option.href}
                <span class="text-[10px] text-muted-foreground">Current</span>
              {/if}
            </button>
          {/each}

          <div class="my-1 border-t border-border/70"></div>
          <div class="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            OPTIMAT Developer
          </div>
          {#each developerResourceOptions as option}
            <button
              class={`flex w-full items-center justify-between px-3 py-2 text-xs transition
                ${currentPath === option.href ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted/70'}`}
              on:click={() => handleBrandSelect(option.href)}
            >
              <span>{option.label}</span>
              {#if currentPath === option.href}
                <span class="text-[10px] text-muted-foreground">Current</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <Separator orientation="vertical" class="h-5 mx-1" />

    <!-- Navigation tabs -->
    <nav class="app-nav flex min-w-0 items-center gap-0.5">
	      {#if showFindTrip}
	        <button
	          class={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition
	            ${currentPath === '/' || currentPath === '/chat'
	              ? 'bg-primary text-primary-foreground'
	              : 'hover:bg-muted text-muted-foreground hover:text-foreground'}`}
	          on:click={() => navigate('/chat')}
	        >
	          {fitMobileViewport ? $t('Find Your Trip') : 'Find Your Trip'}
	        </button>
	      {/if}

	      {#each navItems as item}
	        <button
	          class={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition
	            ${currentPath === item.href
              ? 'bg-primary text-primary-foreground'
              : 'hover:bg-muted text-muted-foreground hover:text-foreground'}`}
          on:click={() => navigate(item.href)}
        >
          {#if item.icon}
            <span class="text-[10px]">{item.icon}</span>
          {/if}
          {fitMobileViewport ? $t(item.label) : item.label}
        </button>
      {/each}

    </nav>

    <!-- Spacer -->
    <div class="nav-spacer flex-1"></div>

    <!-- Page title in header (compact) -->
    {#if title && appMode}
      <div class="page-title flex items-center gap-2 text-xs text-muted-foreground">
        <span class="font-medium text-foreground">{title}</span>
        {#if description}
          <span class="hidden lg:inline">—</span>
          <span class="hidden lg:inline truncate max-w-xs">{description}</span>
        {/if}
      </div>
    {/if}

    <!-- Header actions slot -->
    <div class="flex items-center gap-1">
      <slot name="header-actions" />
    </div>
  </header>

  <!-- Main content area - full viewport -->
  {#if appMode}
    <!-- App mode: edge-to-edge, content fills remaining viewport -->
    <main class="flex-1 min-h-0 flex flex-col overflow-hidden">
      <slot />
    </main>
  {:else}
    <!-- Standard mode with optional title section -->
    {#if title}
      <div class="flex-shrink-0 border-b border-border/40 bg-muted/30 px-4 py-3">
        <div class={`${fullWidth ? '' : 'mx-auto max-w-7xl'}`}>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-3">
              {#if backHref}
                <button
                  class="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition"
                  aria-label="Go back"
                  on:click={() => navigate(backHref)}
                >
                  <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M15 18l-6-6 6-6"></path>
                  </svg>
                </button>
              {/if}
              <div>
                <h1 class="text-base font-semibold leading-tight">{title}</h1>
                {#if description}
                  <p class="text-xs text-muted-foreground">{description}</p>
                {/if}
              </div>
            </div>
            <div class="flex items-center gap-2 text-xs text-muted-foreground">
              <slot name="meta" />
            </div>
          </div>
        </div>
      </div>
    {/if}

    <main class={`flex-1 overflow-auto ${fullWidth ? '' : 'mx-auto max-w-7xl w-full'} p-4`}>
      <slot />
    </main>
  {/if}
</div>

<style>
  .fit-mobile-viewport {
    container: rider-page / size;
    position: fixed;
    top: var(--mobile-viewport-top, 0px);
    left: 0;
    right: 0;
    overflow: hidden;
    height: 100svh;
    height: var(--mobile-viewport-height, 100dvh);
    /* Rotation can update CSS viewport units before the visualViewport event. */
    max-height: 100dvh;
    width: 100%;
    padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
    padding-top: env(safe-area-inset-top);
  }

  @media (max-width: 1024px) {

    .app-header {
      min-height: 3rem;
      height: auto;
      padding-inline: 0.25rem;
    }

    .app-nav {
      flex: 1;
      flex-wrap: wrap;
    }

    .nav-spacer {
      display: none;
    }

    .app-nav :global(button),
    .brand-button {
      min-height: 2.75rem;
      white-space: nowrap;
    }

    .page-title {
      display: none;
    }
  }

  @media (max-width: 430px) {
    .brand-label {
      display: none;
    }
  }

  /* The visual viewport shrinks when the keyboard opens. Let long translated
     labels wrap within their buttons so each tab does not take an entire row. */
  @container rider-page (max-width: 430px) and (max-height: 440px) {
    .app-nav {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
    }

    .app-nav :global(button) {
      justify-content: center;
      padding-inline: 0.25rem;
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
</style>
