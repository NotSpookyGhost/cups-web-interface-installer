/* Native AppKit/WebKit host. Kept in C so both Mac architectures can be cross-built. */
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

typedef void *Obj;
typedef void *Sel;
typedef void (*Method)(void);
#if defined(__arm64__) || defined(__aarch64__)
typedef _Bool BoolCall;
#define BOOL_ENCODING "B"
#else
typedef signed char BoolCall;
#define BOOL_ENCODING "c"
#endif
typedef struct { double x, y; } Point;
typedef struct { double width, height; } Size;
typedef struct { Point origin; Size size; } Rect;
typedef void (^PolicyReply)(long);

static Obj (*class_named)(const char *);
static Sel (*selector)(const char *);
static void *msg;
static Obj app, window, webview;
static pid_t server;
static int control = -1;
static unsigned long local_port;
static unsigned ticks;
static size_t ready_len;
static char ready[192];
static char binary[PATH_MAX];
static int mock;
#ifndef APP_DISPLAY_NAME
#define APP_DISPLAY_NAME "CUPS Web UI"
#endif
typedef void (^ObjectReply)(Obj);
extern char **environ;
extern int _NSGetExecutablePath(char *, uint32_t *);

#define CALL(R, ...) ((R (*)(Obj, Sel, ##__VA_ARGS__))msg)
#define GET(o,s) CALL(Obj)(o,selector(s))
#define SET(o,s,v) CALL(void,Obj)(o,selector(s),v)

static Obj string(const char *s) {
    return CALL(Obj,const char *)(class_named("NSString"),selector("stringWithUTF8String:"),s);
}
static const char *utf8(Obj s) {
    return s ? CALL(const char *)(s,selector("UTF8String")) : NULL;
}
static int same(Obj s, const char *expected) {
    const char *text= utf8(s);
    return text && strcmp(text,expected)==0;
}

static void stop_server(void) {
    if (server > 0) {
        pid_t result;
        do { result = waitpid(server, NULL, WNOHANG); } while (result < 0 && errno == EINTR);
        if (result == 0) (void)kill(server, SIGTERM);
        server = 0;
    }
    if (control >= 0) { close(control); control = -1; }
}

static unsigned long should_terminate(Obj self, Sel cmd, Obj sender) {
    (void)self; (void)cmd; (void)sender;
    stop_server();
    return 1; /* NSTerminateNow. Never wait in the AppKit quit handler. */
}

static BoolCall quit_after_window(Obj self, Sel cmd, Obj sender) {
    (void)self; (void)cmd; (void)sender;
    return 1;
}

static void fail_and_quit(const char *detail) {
    stop_server();
    Obj alert = GET(class_named("NSAlert"),"new");
    SET(alert,"setMessageText:",string("CUPS Web UI couldn't start"));
    SET(alert,"setInformativeText:",string(detail));
    (void)CALL(long)(alert,selector("runModal"));
    SET(app,"terminate:",NULL);
}

static void choose_navigation(Obj self, Sel cmd, Obj view, Obj action, PolicyReply reply) {
    (void)self; (void)cmd; (void)view;
    Obj url = GET(GET(action,"request"),"URL");
    Obj target = GET(action,"targetFrame");
    Obj port = GET(url,"port");
    /* Blob downloads originate from the private local page, and each
       export requires the user's selection of a destination. Never allow
       external navigation or arbitrary external downloads. */
    char blob_prefix[64];
    snprintf(blob_prefix,sizeof(blob_prefix),"blob:http://127.0.0.1:%lu/",local_port);
    const char *absolute_url = utf8(GET(url,"absoluteString"));
    if (absolute_url && local_port && strncmp(absolute_url,blob_prefix,strlen(blob_prefix))==0 &&
        CALL(BoolCall)(action,selector("shouldPerformDownload"))) {
        reply(2); /* WKNavigationActionPolicyDownload */
        return;
    }
    if (target && same(GET(url,"scheme"),"http") && same(GET(url,"host"),"127.0.0.1") &&
        port && CALL(unsigned long)(port,selector("unsignedLongValue")) == local_port) {
        reply(1); /* WKNavigationActionPolicyAllow */
        return;
    }
    reply(0);
    /* Only explicitly clicked documentation links may open out of the WebView. */
    if (CALL(long)(action,selector("navigationType")) == 0 && same(GET(url,"scheme"),"https")) {
        Obj host = GET(url,"host");
        if (same(host,"opensource.org") || same(host,"www.cups.org") || same(host,"www.apple.com")) {
            Obj workspace = GET(class_named("NSWorkspace"),"sharedWorkspace");
            (void)CALL(BoolCall,Obj)(workspace,selector("openURL:"),url);
        }
    }
}

/* WebKit's file chooser for PPD uploads. The user selects the file; the
   existing API validates the contents again before CUPS receives it. */
static void open_panel(Obj self, Sel cmd, Obj view, Obj parameters, Obj frame, ObjectReply reply) {
    (void)self; (void)cmd; (void)view; (void)parameters;
    if (!CALL(BoolCall)(frame,selector("isMainFrame"))) { reply(NULL); return; }
    Obj panel=GET(class_named("NSOpenPanel"),"openPanel");
    CALL(void,BoolCall)(panel,selector("setCanChooseDirectories:"),0);
    CALL(void,BoolCall)(panel,selector("setCanChooseFiles:"),1);
    CALL(void,BoolCall)(panel,selector("setAllowsMultipleSelection:"),0);
    reply(CALL(long)(panel,selector("runModal"))==1 ? GET(panel,"URLs") : NULL);
}

static void did_become_download(Obj self, Sel cmd, Obj view, Obj action, Obj download) {
    (void)cmd; (void)view; (void)action;
    SET(download,"setDelegate:",self);
}

static void choose_download_destination(Obj self, Sel cmd, Obj download, Obj response, Obj suggested, ObjectReply reply) {
    (void)self; (void)cmd; (void)download; (void)response;
    /* Use a native Save As panel, not an automatic filesystem write. */
    Obj panel=GET(class_named("NSSavePanel"),"savePanel");
    Obj name=GET(suggested,"lastPathComponent");
    SET(panel,"setNameFieldStringValue:", name ? name : string("cups-log.txt"));
    CALL(void,BoolCall)(panel,selector("setCanCreateDirectories:"),1);
    reply(CALL(long)(panel,selector("runModal"))==1 ? GET(panel,"URL") : NULL);
}

static void failed_navigation(Obj self, Sel cmd, Obj view, Obj nav, Obj error) {
    (void)self; (void)cmd; (void)view; (void)nav;
    /* WebKit can report a cancelled navigation when leaving the app on purpose. */
    if (CALL(long)(error,selector("code")) == -999) return;
    fail_and_quit("The local print settings page could not load. Quit and reopen the app.");
}

static int parse_ready(void) {
    static const char prefix[] = "http://127.0.0.1:";
    if (strncmp(ready,prefix,sizeof(prefix)-1)!=0) return 0;
    char *tail = NULL;
    const char *digits = ready + sizeof(prefix)-1;
    errno = 0;
    unsigned long port = strtoul(digits,&tail,10);
    if (errno || tail==digits || tail-digits>5 || !port || port>65535 ||
        strncmp(tail,"/?token=",8)!=0) return 0;
    for (const char *p=digits; p<tail; p++) if (*p<'0' || *p>'9') return 0;
    const char *token = tail+8;
    if (strlen(token)!=32 || strspn(token,"0123456789abcdef")!=32) return 0;
    local_port=port;
    return 1;
}

static void load_page(Obj delegate) {
    Obj config=GET(class_named("WKWebViewConfiguration"),"new");
    SET(config,"setWebsiteDataStore:",GET(class_named("WKWebsiteDataStore"),"nonPersistentDataStore"));
    Rect frame = {{0,0},{1000,700}};
    webview=CALL(Obj,Rect,Obj)(GET(class_named("WKWebView"),"alloc"),selector("initWithFrame:configuration:"),frame,config);
    if (!webview) { fail_and_quit("The Mac web view could not be created."); return; }
    SET(webview,"setNavigationDelegate:",delegate);
    SET(webview,"setUIDelegate:",delegate);
    SET(window,"setContentView:",webview);
    Obj url = CALL(Obj,Obj)(class_named("NSURL"),selector("URLWithString:"),string(ready));
    Obj request = CALL(Obj,Obj)(class_named("NSURLRequest"),selector("requestWithURL:"),url);
    (void)CALL(Obj,Obj)(webview,selector("loadRequest:"),request);
    memset(ready,0,sizeof(ready));
}

static void poll_server(Obj self, Sel cmd, Obj timer) {
    (void)cmd;
    if (server <= 0) return;
    if (waitpid(server,NULL,WNOHANG)==server) {
        server=0;
        CALL(void)(timer,selector("invalidate"));
        fail_and_quit("The bundled print settings server stopped. Reopen CUPS Web UI to try again.");
        return;
    }
    if (local_port) return;
    ssize_t n = read(control,ready+ready_len,sizeof(ready)-1-ready_len);
    if (n > 0) {
        ready_len += (size_t)n;
        ready[ready_len]='\0';
        char *line = strchr(ready,'\n');
        if (line) {
            *line='\0';
            if (parse_ready()) { load_page(self); return; }
            n=0;
        }
    }
    if (++ticks > 100 || ready_len == sizeof(ready)-1 || n==0 ||
        (n<0 && errno!=EAGAIN && errno!=EWOULDBLOCK && errno!=EINTR)) {
        CALL(void)(timer,selector("invalidate"));
        fail_and_quit("The local print settings server did not become ready.");
    }
}

static int start_server(void) {
    int sockets[2];
    if (socketpair(AF_UNIX,SOCK_STREAM,0,sockets)!=0) return errno;
    for (int i=0;i<2;i++) {
        if (fcntl(sockets[i],F_SETFD,FD_CLOEXEC)<0) {
            const int rc=errno; close(sockets[0]); close(sockets[1]); return rc;
        }
    }
    if (fcntl(sockets[0],F_SETFL,O_NONBLOCK)<0) {
        const int rc=errno; close(sockets[0]); close(sockets[1]); return rc;
    }
    #ifdef PORTABLE_PRESETS
    char *args[] = { binary, "-desktop-session", "-portable-presets", mock ? "-mock" : NULL, NULL };
#else
    char *args[] = { binary, "-desktop-session", mock ? "-mock" : NULL, NULL };
#endif
    posix_spawn_file_actions_t actions;
    int rc = posix_spawn_file_actions_init(&actions);
    if (rc==0) {
        rc=posix_spawn_file_actions_adddup2(&actions,sockets[1],STDIN_FILENO);
        if (rc==0) rc=posix_spawn_file_actions_adddup2(&actions,sockets[1],STDOUT_FILENO);
        if (rc==0) rc=posix_spawn_file_actions_addopen(&actions,STDERR_FILENO,"/dev/null",O_WRONLY,0);
        if (rc==0) rc=posix_spawn(&server,binary,&actions,NULL,args,environ);
        posix_spawn_file_actions_destroy(&actions);
    }
    close(sockets[1]);
    if (rc==0) control=sockets[0];
    else close(sockets[0]);
    return rc;
}

static Obj menu_item(Obj menu, const char *title, const char *action, const char *shortcut) {
    return CALL(Obj,Obj,Sel,Obj)(menu,selector("addItemWithTitle:action:keyEquivalent:"),
                               string(title), selector(action), string(shortcut));
}

static void did_finish(Obj self, Sel cmd, Obj note) {
    (void)cmd; (void)note;
    Obj bar=GET(class_named("NSMenu"),"new");
    Obj item=GET(class_named("NSMenuItem"),"new");
    Obj menu=GET(class_named("NSMenu"),"new");
    SET(menu_item(menu,"Quit " APP_DISPLAY_NAME,"terminate:","q"),"setTarget:",app);
    SET(item,"setSubmenu:",menu);
    SET(bar,"addItem:",item);
    Obj editItem=GET(class_named("NSMenuItem"),"new");
    Obj edit=CALL(Obj,Obj)(GET(class_named("NSMenu"),"alloc"),selector("initWithTitle:"),string("Edit"));
    menu_item(edit,"Cut","cut:","x");
    menu_item(edit,"Copy","copy:","c");
    menu_item(edit,"Paste","paste:","v");
    menu_item(edit,"Select All","selectAll:","a");
    SET(editItem,"setSubmenu:",edit);
    SET(bar,"addItem:",editItem);
    Obj windowItem=GET(class_named("NSMenuItem"),"new");
    Obj windowMenu=CALL(Obj,Obj)(GET(class_named("NSMenu"),"alloc"),selector("initWithTitle:"),string("Window"));
    menu_item(windowMenu,"Close Window","performClose:","w");
    SET(windowItem,"setSubmenu:",windowMenu);
    SET(bar,"addItem:",windowItem);
    SET(app,"setMainMenu:",bar);

    Rect frame={{0,0},{1000,700}};
    /* Titled, closable, miniaturizable, resizable. */
    window=CALL(Obj,Rect,unsigned long,unsigned long,BoolCall)(
        GET(class_named("NSWindow"),"alloc"),selector("initWithContentRect:styleMask:backing:defer:"),frame,15UL,2UL,0);
    if (!window) { fail_and_quit("The application window could not be created."); return; }
    CALL(void,BoolCall)(window,selector("setReleasedWhenClosed:"),0);
    CALL(void,Size)(window,selector("setMinSize:"),(Size){540,400});
#ifdef PORTABLE_PRESETS
    /* Inherit the system Aqua/Dark Aqua appearance and use its dynamic native
       window colour while WebKit loads the neutral, system-themed document. */
    SET(window,"setAppearance:",NULL);
    SET(window,"setBackgroundColor:",GET(class_named("NSColor"),"windowBackgroundColor"));
#endif
    SET(window,"setTitle:",string(APP_DISPLAY_NAME));
    CALL(void)(window,selector("center"));
    SET(window,"makeKeyAndOrderFront:",NULL);
    CALL(void,BoolCall)(app,selector("activateIgnoringOtherApps:"),1);
    if (start_server()!=0) { fail_and_quit("The bundled server could not be started."); return; }
    CALL(Obj,double,Obj,Sel,Obj,BoolCall)(class_named("NSTimer"),
        selector("scheduledTimerWithTimeInterval:target:selector:userInfo:repeats:"),
        0.1,self,selector("pollServer:"),NULL,1);
}

int main(int argc, char **argv) {
    if (geteuid()==0) return 1;
    for (int i=1;i<argc;i++) if (strcmp(argv[i],"--mock")==0) mock=1;
    char path[PATH_MAX], absolute[PATH_MAX];
    uint32_t n=sizeof(path);
    if (_NSGetExecutablePath(path,&n)!=0 || !realpath(path,absolute)) return 1;
    char *slash=strrchr(absolute,'/');
    if (!slash) return 1;
    *slash=0;
    if (snprintf(binary,sizeof(binary),"%s/cups-webui",absolute)>=(int)sizeof(binary)) return 1;

    void *objc=dlopen("/usr/lib/libobjc.A.dylib",RTLD_NOW|RTLD_GLOBAL);
    if (!objc || !dlopen("/System/Library/Frameworks/AppKit.framework/AppKit",RTLD_NOW|RTLD_GLOBAL) ||
        !dlopen("/System/Library/Frameworks/WebKit.framework/WebKit",RTLD_NOW|RTLD_GLOBAL)) return 1;
    class_named=dlsym(objc,"objc_getClass");
    selector=dlsym(objc,"sel_registerName");
    msg=dlsym(objc,"objc_msgSend");
    Obj (*alloc_class)(Obj,const char *,size_t)=dlsym(objc,"objc_allocateClassPair");
    BoolCall (*add_method)(Obj,Sel,Method,const char *)=dlsym(objc,"class_addMethod");
    void (*register_class)(Obj)=dlsym(objc,"objc_registerClassPair");
    if (!class_named||!selector||!msg||!alloc_class||!add_method||!register_class) return 1;
    Obj pool=GET(class_named("NSAutoreleasePool"),"new");
    Obj cls=alloc_class(class_named("NSObject"),"ByteDevCUPSAppDelegate",0);
    if (!cls ||
        !add_method(cls,selector("applicationDidFinishLaunching:"),(Method)did_finish,"v@:@") ||
        !add_method(cls,selector("applicationShouldTerminate:"),(Method)should_terminate,"Q@:@") ||
        !add_method(cls,selector("applicationShouldTerminateAfterLastWindowClosed:"),(Method)quit_after_window,BOOL_ENCODING "@:@") ||
        !add_method(cls,selector("pollServer:"),(Method)poll_server,"v@:@") ||
        !add_method(cls,selector("webView:decidePolicyForNavigationAction:decisionHandler:"),(Method)choose_navigation,"v@:@@@?") ||
        !add_method(cls,selector("webView:didFailProvisionalNavigation:withError:"),(Method)failed_navigation,"v@:@@@") ||
        !add_method(cls,selector("webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:"),(Method)open_panel,"v@:@@@@?") ||
        !add_method(cls,selector("webView:navigationAction:didBecomeDownload:"),(Method)did_become_download,"v@:@@@") ||
        !add_method(cls,selector("download:decideDestinationUsingResponse:suggestedFilename:completionHandler:"),(Method)choose_download_destination,"v@:@@@@?")) return 1;
    register_class(cls);
    Obj delegate=GET(cls,"new");
    app=GET(class_named("NSApplication"),"sharedApplication");
    if (!app || !delegate) return 1;
    CALL(BoolCall,long)(app,selector("setActivationPolicy:"),0L);
    SET(app,"setDelegate:",delegate);
    atexit(stop_server);
    CALL(void)(app,selector("run"));
    CALL(void)(pool,selector("drain"));
    return 0;
}
