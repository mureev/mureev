# Terminal architecture

[One HTML file](../content/index.html) holds the markup, themes and JavaScript.
The browser runs the same source that a reader sees in the repository.

## First paint and failure

The first script restores a saved theme. Ordinary HTML provides the name,
contact links and both CVs. The module renders the terminal before switching
visibility and taking over keyboard input. A missing module leaves the links usable.
After 4.7 seconds the monogram settles and only the wave moves. The page suspends
drawing outside the viewport or in a hidden tab. Input and commands pause it.
Reduced motion keeps the first frame. Without a 2D context or in forced colors,
the terminal keeps its text logo. Clearing the terminal stops the animation.
The [404](../content/404.html) and [50x](../content/50x.html) pages stand alone.

## From input to output

1. A textarea receives edits, composition and paste. The visible row mirrors
   the value and caret. A native button submits a command through a separate
   form. The handler cancels navigation and uses the same executor.
2. The pure core between `@core-start` and `@core-end` parses the command.
   The shell supplies time and theme. Commands return data describing lines,
   links, images and effects.
3. The shell renders text nodes and applies effects. History lives in the tab.
   Only the theme goes to local storage. The optional GIF is requested on demand.

Every page pins its inline blocks by hash. The terminal enforces Trusted Types.
The [server headers](../conf/security-headers.inc) add protection that requires
an HTTP response.

## Serving and shipping

[nginx](../conf/default.conf) chooses HTML or [plain text](../content/index.txt)
by user agent. It serves static files and maps error statuses to the standalone
pages. The [image](../Dockerfile) normalizes permissions. CVs are mounted separately.
The [release guide](../GUIDE.md#release-and-recovery) covers verification and rollback.
