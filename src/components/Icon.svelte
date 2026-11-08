<script>
    let { name } = $props();
    const paths = {
        'circle-dot': 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 12h.01',
        flag: 'M5 21V3M5 3h14l-3 5 3 5H5',
        info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v6M12 7h.01',
        refresh: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
        play: 'M7 4l14 8-14 8z',
        pause: 'M8 4v16M16 4v16',
        history: 'M3 11a9 9 0 1 1 3 8M3 4v7h7M12 7v5l3 2',
        edit: 'M4 16L16 4l4 4L8 20H4z',
        copy: 'M8 8h13v13H8zM16 8V3H3v13h5',
        trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
        mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8',
        audio: 'M3 10v4M7 6v12M12 3v18M17 6v12M21 10v4',
        pin: 'M9 3h6l-1 6 4 4v2H6v-2l4-4zM12 15v7',
        stop: 'M5 5h14v14H5z',
        underline: 'M6 3v7a6 6 0 0 0 12 0V3M4 21h16',
        highlight: 'M8 3h8v12H8zM6 21h12M10 15v3h4v-3',
        sort: 'M8 3v18M4 7l4-4 4 4M16 21V3M12 17l4 4 4-4',
        filter: 'M3 4h18l-7 8v8l-4-2v-6z',
        'chevron-left': 'M15 5l-7 7 7 7',
        'chevron-right': 'M9 5l7 7-7 7',
        chevron: 'M9 5l7 7-7 7',
        check: 'M5 12l4 4L19 6',
        triangle: 'M9 5l8 7-8 7z',
        ordered: 'M9 6h12M9 12h12M9 18h12M3 4h1v5M3 14c0-2 3-2 3 0 0 1-3 3-3 4h3',
        quote: 'M4 6h6v6H4zM10 12c0 4-2 6-5 6M14 6h6v6h-6zM20 12c0 4-2 6-5 6',
        menu: 'M5 9.5h14M5 14.5h9',
        search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
        plus: 'M12 4v16M4 12h16',
        close: 'M6 6l12 12M18 6L6 18',
        more: 'M5 12h.01M12 12h.01M19 12h.01',
        send: 'M3 3l19 9-19 9 4-9-4-9M7 12h15',
        image: 'M3 3h18v18H3zM3 17l6-6 5 5 3-3 4 4M8 7h.01',
        hash: 'M9 3L7 21M17 3l-2 18M3 9h18M3 15h18',
        bold: 'M6 3h7a4.5 4.5 0 0 1 0 9H6V3M6 12h8a4.5 4.5 0 0 1 0 9H6v-9',
        list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
        calendar: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
        settings: 'M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
        exit: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
        grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
        link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
        tag: 'M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.42l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42zM7.5 7.5h.01'
    };
</script>

<svg
    class={'qm-icon-' + name}
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"><path d={paths[name] || paths.hash} /></svg
>
