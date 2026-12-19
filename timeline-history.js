// General history behind the Timeline view (#viz=timeline, timeline.js): a short hand-written list of eras the family lived
// through. Nothing here is about a person, so it is a plain file. `from` and `to` are years (both inclusive); `short` is the name used when the full one would crowd the scale; `hue` is the
// band's colour on the HSL wheel; `text` is what a tap on the band's label shows. Bands may overlap.
window.TimelineHistory = [
  { id: "1848", short: "1848", label: "1848 revolutions", from: 1848, to: 1849, hue: 300,
    text: "1848-1849. Revolutions swept Europe. In Hungary the war of independence against the Habsburgs was crushed in 1849, and many of those who took part fled abroad." },
  { id: "prairie", short: "Prairies", label: "Prairie settlement", from: 1872, to: 1914, hue: 100,
    text: "1872-1914. The prairies of the United States and Canada were opened to homesteaders (the US Homestead Act of 1862, Canada's Dominion Lands Act of 1872). The biggest rush onto the Canadian prairies came between 1896 and 1914." },
  { id: "wave", short: "Emigration", label: "Emigration wave", from: 1880, to: 1914, hue: 28,
    text: "1880s-1914. Millions left Central and Eastern Europe, the Austro-Hungarian and Russian empires above all, for North America." },
  { id: "ww1", short: "WWI", label: "First World War", from: 1914, to: 1918, hue: 350,
    text: "1914-1918. The First World War. Hungary fought as half of Austria-Hungary; the empire broke up in 1918 and Hungary lost two thirds of its land in 1920." },
  { id: "flu", short: "Flu", label: "Spanish flu", from: 1918, to: 1920, hue: 165,
    text: "1918-1920. The influenza pandemic killed some 50 million people worldwide in three waves, hardest on young adults." },
  { id: "depression", short: "Depression", label: "Great Depression", from: 1929, to: 1939, hue: 42,
    text: "1929-1939. Mass unemployment and failed farms in North America and Europe; on the prairies, drought and dust storms came with it." },
  { id: "holocaust", short: "Holocaust", label: "The Holocaust", from: 1933, to: 1945, hue: 270,
    text: "1933-1945. The Nazi persecution and murder of six million Jews. In Hungary the deportations of 1944 sent about 440,000 Jews to Auschwitz within weeks; the Jews of the capital were shut into a ghetto that winter." },
  { id: "ww2", short: "WWII", label: "Second World War", from: 1939, to: 1945, hue: 215,
    text: "1939-1945. The Second World War. Hungary joined the Axis; Germany occupied it in March 1944, and Soviet troops took the capital in February 1945." },
  { id: "1956", short: "1956", label: "1956 uprising", from: 1956, to: 1957, hue: 180,
    text: "1956. The Hungarian uprising against Soviet-backed rule, crushed in November. About 200,000 Hungarians fled the country." },
];
