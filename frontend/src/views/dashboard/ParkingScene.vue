<template>
  <svg viewBox="0 0 450 210" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="body" x2=".25" y2="1">
        <stop stop-color="#fff"/><stop offset=".5" stop-color="#e9f6ff"/><stop offset="1" stop-color="#82aff5"/>
      </linearGradient>
      <linearGradient id="glass" x2="1" y2="1">
        <stop stop-color="#628fdf"/><stop offset=".6" stop-color="#224787"/><stop offset="1" stop-color="#112b60"/>
      </linearGradient>
      <linearGradient id="sign" x2=".8" y2="1">
        <stop stop-color="#89d9ff"/><stop offset="1" stop-color="#4886ec"/>
      </linearGradient>
    </defs>
    <g opacity=".2" stroke="white" stroke-width="2">
      <path d="M0 169L390 82l100 21M114 214l360-85M-30 204l203-47 169 51M310 64l136-28"/>
      <path d="M10 185l440-99" stroke-dasharray="24 14"/>
    </g>
    <g fill="#bbddff" opacity=".13">
      <path d="M0 148v-32h27V94h17V65h44v23h25V46h22V30h27v20h15v55h50v25z"/>
      <path d="M320 89V34h28V6h39v63h12V29h28v19h30v40z"/>
    </g>
    <path d="M370 68v78l8 2V67" fill="#b8d7ff"/>
    <path d="M378 68v80l5-2V66" fill="#689be1"/>
    <g transform="translate(345 20) skewY(8)">
      <rect width="62" height="63" x="4" y="-2" rx="11" fill="#8fbcff"/>
      <rect width="62" height="63" rx="11" fill="url(#sign)" stroke="#d6f3ff" stroke-width="2"/>
      <path fill="#fff" fill-rule="evenodd" d="M18 51V12h17a13 13 0 010 26h-8v13zm9-21h7a5 5 0 000-10h-7z"/>
    </g>
    <path d="M43 158l138 37 197-58-129-22z" fill="#123ca0" opacity=".43"/>
    <g transform="translate(4 0)">
      <path d="M102 143l23 26 76 11 23-4 75-24 24-11 2-39-193 5z" fill="#152d59"/>
      <g v-for="(x,i) in [221,303]" :key="x" :transform="'translate('+x+' '+(i?136:158)+') skewY(-12)'">
        <ellipse rx="16" ry="24" fill="#0e2351"/><ellipse cx="4" rx="13" ry="22" fill="#263e6c"/>
        <ellipse cx="5" rx="10" ry="17" fill="#aac8ef"/><ellipse cx="6" rx="7" ry="13" fill="#425d94"/>
        <path d="M6-14V14M-2-6l16 12M-2 6L14-6" stroke="#d6ecff" stroke-width="2"/>
      </g>
      <path d="M63 149l1-14q-1-16 13-23l43-18 36-33q8-7 22-8 52-5 90 2 14 2 25 14l25 24q9 6 10 16l-2 22-7 5c0-35-32-35-35 6l-46 15c-2-38-35-30-37 12l-26 7q-57-3-105-17z" fill="url(#body)"/>
      <path d="M124 94l37-31q6-4 17-5 41-1 67 5-17 10-41 37zM212 101q22-28 39-36 18-5 36 10l18 17z" fill="url(#glass)"/>
      <path d="M263 65l6 31m-31 3l-8 6m46-11l7 26" stroke="#162f5f" stroke-width="4"/>
      <path d="M207 106l-8 24-5 22m74-52l5 37m-33 7l42-12" stroke="#709acc"/>
      <path d="M208 102l14-6q11 0 9 7l-16 4-10-1" fill="#edf8ff"/>
      <path d="M64 132l34 5 49 3 49-9-11 14-30 7-63-5-23-6z" fill="#173764"/>
      <path d="M68 133l28 5-5 5-22-5zm85 9l34-7-5 6-26 6z" fill="#efffff"/>
      <path d="M78 151q55 16 108 7l-11 12q-65-2-99-14z" fill="#295184"/>
      <path d="M95 109l18-8 80 7-37 20" stroke="#fff" stroke-width="2" opacity=".9"/>
      <path d="M111 151l30 3v10l-30-4z" fill="#3d78ef"/>
      <path d="M319 99l8 7v8l-15-8z" fill="#ff786e"/>
      <path d="M240 108l12-1m32-4l10-1" stroke="#416998" stroke-width="2.5" stroke-linecap="round"/>
    </g>
  </svg>
</template>
