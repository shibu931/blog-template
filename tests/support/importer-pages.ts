/**
 * Hand-written archived-page fixtures for the Story Importer. They imitate old story sites:
 * table layouts, font tags, <br><br> paragraphs, ads, navigation, Wayback leftovers. The
 * story text includes adult vocabulary on purpose: extraction must keep it unchanged.
 */

export const STORY_PARAGRAPHS = [
  "The rain had not stopped for three days when Mara finally knocked on the door of the lake house.",
  "“You came,” Daniel said, stepping aside. “I honestly thought you wouldn’t.”",
  "“Neither did I.” She shook the water from her coat — and laughed, because what the fuck else was there to do? “Don’t look at me like that.”",
  "He poured two glasses of wine; the bottle was older than both of them. Outside, the wind dragged at the shutters, and somewhere a loose gutter banged in no particular rhythm.",
  "They talked until the fire burned low: about the city, about the job she had quit, about the summer they had spent pretending not to want each other. It was easy, and then suddenly it wasn’t.",
  "“Say it,” she whispered. “Say what you’ve been thinking since I walked in.”",
  "“That I want you,” he said. “That I’ve wanted you every damn day for two years.”",
];

const storyHtml = STORY_PARAGRAPHS.map((p) => `<p>${p}</p>`).join("\n");

export const NORMAL_STORY = `<!DOCTYPE html>
<html><head>
<meta charset="utf-8">
<title>The Lake House - Part 1 | Velvet Nights Stories</title>
<meta name="description" content="Mara returns to the lake house after two years.">
<meta name="keywords" content="romance, reunion, lake">
<meta property="og:site_name" content="Velvet Nights Stories">
<meta property="article:published_time" content="2014-06-02T20:15:00Z">
<script>var _gaq = _gaq || []; _gaq.push(['_trackPageview']);</script>
<link rel="next" href="/stories/the-lake-house-part-2/">
</head>
<body>
<!-- BEGIN WAYBACK TOOLBAR INSERT --><div id="wm-ipp-base">Wayback toolbar</div><!-- END WAYBACK TOOLBAR INSERT -->
<div id="header"><a href="/">Velvet Nights</a><ul class="menu"><li><a href="/romance">Romance</a></li><li><a href="/new">New stories</a></li><li><a href="/top">Top rated</a></li></ul></div>
<div class="breadcrumb"><a href="/">Home</a> &raquo; <a href="/romance">Romance</a> &raquo; <a href="/romance/reunion">Reunion</a></div>
<div id="wrap">
  <div id="content">
    <h1>The Lake House - Part 1</h1>
    <div class="byline">by Velvet Rose</div>
    <div class="ad-slot"><a href="http://ads.example.net/click?1">HOT SINGLES IN YOUR AREA</a></div>
    <div class="storytext">
${storyHtml}
    </div>
    <div class="share-buttons"><a href="#">Share on Facebook</a> <a href="#">Tweet</a></div>
    <p class="nav-links"><a href="https://web.archive.org/web/20150101000000/http://velvetnights.example/stories/the-lake-house-part-2/">Next part &raquo;</a></p>
    <div class="tags">Tags: <a rel="tag" href="/tag/romance">romance</a>, <a rel="tag" href="/tag/second-chances">second chances</a></div>
    <div id="comments"><h3>12 comments</h3><p>Great story!! Write more please!!!</p></div>
  </div>
  <div id="sidebar"><div class="widget"><h3>Top stories</h3><ul><li><a href="/a">A story</a></li><li><a href="/b">Another story</a></li></ul></div>
  <div class="advert"><img src="/banner.gif" alt="banner"></div></div>
</div>
<div id="footer">&copy; 2014 Velvet Nights. <a href="/terms">Terms</a> | <a href="/contact">Contact</a></div>
<div class="cookie-banner">We use cookies. <button>OK</button></div>
</body></html>`;

/** 2003-style layout: tables, font tags and <br><br> instead of paragraphs; windows-1252 punctuation as entities. */
export const TABLE_STORY = `<html><head><title>Summer Storm (Chapter 3)</title></head>
<body bgcolor="#000000">
<table width="100%"><tr>
<td width="150" valign="top" class="nav"><a href="/">Home</a><br><a href="/new.html">New</a><br><a href="/authors.html">Authors</a><br><a href="/submit.html">Submit</a></td>
<td valign="top"><font face="Verdana" size="2">
<b>Summer Storm (Chapter 3)</b><br>
by <i>NightOwl</i><br><br>
It was after midnight when the power went out. Jess swore under her breath &#8212; &#8220;Shit, not now&#8221; &#8212; and felt her way along the hallway wall.<br><br>
The house creaked around her. Somewhere upstairs a window was open; she could hear the storm pushing through it, cold and wet and loud, and she counted the seconds between flashes like she had as a child.<br><br>
&#8220;Ben?&#8221; she called. Nothing. Then, from the dark at the bottom of the stairs: &#8220;I&#8217;m here.&#8221;<br><br>
<i>Of course you are,</i> she thought, and for the first time all night she smiled.<br><br>
<center>* * *</center><br>
By morning the storm had moved out over the water, leaving the yard full of branches and the air clean and sharp. Neither of them mentioned the night before, but neither of them left, either.<br><br>
<a href="chapter4.html">Chapter 4 &gt;&gt;</a>
</font></td>
<td width="160" valign="top"><a href="http://sponsor.example/"><img src="ad1.gif"></a><br><a href="http://sponsor.example/2"><img src="ad2.gif"></a><br>Sponsored links: <a href="http://x.example">Cheap pills</a> <a href="http://y.example">Casino</a></td>
</tr></table>
</body></html>`;

export const AD_HEAVY_STORY = `<html><head><title>Late Shift</title></head><body>
${Array.from({ length: 8 }, (_, i) => `<div class="ads"><a href="http://ad${i}.example/">Click here for amazing deals number ${i}</a> <a href="http://ad${i}.example/b">More offers</a></div>`).join("\n")}
<div class="post"><h1>Late Shift</h1>
<p>The diner was empty except for a trucker asleep in the corner booth and Lena, who had been refilling the same three ketchup bottles for twenty minutes.</p>
<div class="adsbygoogle">Advertisement</div>
<p>When the bell over the door rang she didn’t look up. She knew the footsteps. Everyone in town knew Cole’s boots, and everyone in town had an opinion about where they had been.</p>
<p>“Coffee?” she asked. “Or are you here to apologise?”</p>
<div class="sponsored">Sponsored: Meet singles tonight!</div>
<p>He sat at the counter and folded his hands, and for a long moment he said nothing at all. Then he told her the truth, all of it, and she listened without interrupting once.</p>
</div>
<div class="popup">Subscribe to our newsletter!</div>
</body></html>`;

export const NAV_HEAVY_STORY = `<html><head><title>Snowed In</title></head><body>
<nav>${Array.from({ length: 40 }, (_, i) => `<a href="/cat/${i}">Category ${i}</a>`).join(" | ")}</nav>
<div class="navigation"><ul>${Array.from({ length: 30 }, (_, i) => `<li><a href="/story/${i}">Story number ${i} in our archive</a></li>`).join("")}</ul></div>
<article><h1>Snowed In</h1>
<p>The forecast had promised a dusting. By noon the drifts were up to the windowsills, and the road down the mountain had disappeared under a single smooth sheet of white.</p>
<p>Tom found her in the kitchen, staring at the empty bread box as if it had personally betrayed her. “We have pasta,” he offered. “And wine. And absolutely nowhere to be.”</p>
<p>She turned around slowly. “Is that a promise or a threat?”</p>
<p>“Whichever you prefer,” he said, and she laughed for the first time in weeks.</p>
</article>
<div class="pagination"><a href="/page/2">2</a> <a href="/page/3">3</a></div>
</body></html>`;

export const REDIRECT_PAGE = `<html><head><meta http-equiv="refresh" content="0; url=http://velvetnights.example/stories/moved/"><title>Moved</title></head><body>Redirecting...</body></html>`;

export const FOR_SALE_PAGE = `<html><head><title>velvetnights.example is for sale</title></head><body><h1>This domain is for sale!</h1><p>Buy this domain today. Make an offer on this domain with our secure broker.</p><a href="https://broker.example">Contact broker</a></body></html>`;

export const EMPTY_PAGE = `<html><head><title>Story</title></head><body><div id="content"></div></body></html>`;

export const AD_ONLY_PAGE = `<html><head><title>Best links</title></head><body>${Array.from({ length: 60 }, (_, i) => `<a href="http://link${i}.example/">Great offer ${i} today only</a>`).join(" ")}</body></html>`;

/** Capture cut off mid-story (no closing tags, last sentence unfinished). */
export const PARTIAL_STORY = `<html><head><title>Night Train</title></head><body>
<div class="story"><h1>Night Train</h1>
<p>The sleeper car smelled of old velvet and diesel. Anna had paid for a private compartment and got, instead, a stranger with a paperback and very good shoes.</p>
<p>“I think you have my seat,” she said. He looked at the ticket, then at her, and smiled in a way that made her forget what she had been going to say next.</p>
<p>Somewhere past midnight the train stopped in a station with no name, and the lights in the corridor flickered, and he leaned over and said that he had a confession to make, and she`;

/** Story body only in JSON-LD (the page body is a JS app shell). */
export const JSONLD_STORY = `<html><head><title>Afterglow</title>
<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Article",
  headline: "Afterglow",
  author: { "@type": "Person", name: "Indigo" },
  datePublished: "2016-09-10",
  articleBody:
    "They watched the sun go down from the roof of her building, legs dangling over the edge, sharing a bottle of cheap champagne straight from the neck.\n\n“To bad decisions,” she said.\n\n“To the best ones,” he answered, and took the bottle from her hand, and kissed her before the light was completely gone from the sky over the river and the city below.",
})}</script>
</head><body><div id="app">Loading…</div></body></html>`;
