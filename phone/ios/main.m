// Poke Studio on an iPhone or iPad: one full-screen page, served by the studio on your own PC. The code from the PC holds its address and
// the fingerprint of its key. Only a PC with that key is ever shown; anything else is refused, whatever its address.
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <Security/Security.h>
#import <CommonCrypto/CommonDigest.h>
#import <arpa/inet.h>
#import <fcntl.h>
#import <ifaddrs.h>
#import <net/if.h>
#import <poll.h>
#import <sys/socket.h>
#import <unistd.h>

@interface Page : UIViewController <WKNavigationDelegate, WKUIDelegate>
@property (copy) NSString *key;      // from a scanned picture: lets this phone straight in, once
@property (nonatomic, strong) WKWebView *web;
@property (nonatomic, strong) NSMutableArray<NSString *> *left;      // addresses still to try while looking for the PC
@property (nonatomic) BOOL searching;
- (void)pair:(NSString *)code;
@end

static NSUserDefaults *store(void) { return NSUserDefaults.standardUserDefaults; }

// Every address of this home network that answers on the studio's port. Runs off the main thread.
static NSMutableArray<NSString *> *listening(int port) {
    NSMutableArray *out = [NSMutableArray array];
    struct ifaddrs *all = NULL;
    if (getifaddrs(&all)) return out;
    for (struct ifaddrs *i = all; i; i = i->ifa_next) {
        if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET || (i->ifa_flags & IFF_LOOPBACK) || strncmp(i->ifa_name, "en", 2)) continue;
        uint32_t me = ntohl(((struct sockaddr_in *)i->ifa_addr)->sin_addr.s_addr);
        for (int from = 1; from < 255; from += 64) {      // 64 at a time
            struct pollfd p[64];
            uint32_t ip[64];
            int n = 0;
            for (int k = from; k < from + 64 && k < 255; k++) {
                int s = socket(AF_INET, SOCK_STREAM, 0);
                if (s < 0) continue;
                fcntl(s, F_SETFL, O_NONBLOCK);
                struct sockaddr_in a = {.sin_len = sizeof a, .sin_family = AF_INET, .sin_port = htons(port), .sin_addr.s_addr = htonl((me & 0xffffff00) | k)};
                connect(s, (struct sockaddr *)&a, sizeof a);
                ip[n] = a.sin_addr.s_addr;
                p[n++] = (struct pollfd){.fd = s, .events = POLLOUT};
            }
            NSDate *end = [NSDate dateWithTimeIntervalSinceNow:.9];
            while (end.timeIntervalSinceNow > 0) {
                poll(p, n, 100);
                for (int k = 0; k < n; k++) {
                    if (p[k].fd < 0 || !p[k].revents) continue;
                    int e = 1;
                    socklen_t l = sizeof e;
                    getsockopt(p[k].fd, SOL_SOCKET, SO_ERROR, &e, &l);
                    if (!e && (p[k].revents & POLLOUT)) [out addObject:@(inet_ntoa((struct in_addr){ip[k]}))];
                    close(p[k].fd);
                    p[k].fd = -1;
                }
            }
            for (int k = 0; k < n; k++) if (p[k].fd >= 0) close(p[k].fd);
        }
    }
    freeifaddrs(all);
    return out;
}

@implementation Page

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:32 / 255. green:36 / 255. blue:44 / 255. alpha:1];
    WKWebViewConfiguration *c = [WKWebViewConfiguration new];
    c.allowsInlineMediaPlayback = YES;
    c.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    c.applicationNameForUserAgent = [NSString stringWithFormat:@"PokeStudio/APPVERSION (%@)", UIDevice.currentDevice.model];
    self.web = [[WKWebView alloc] initWithFrame:self.view.bounds configuration:c];
    self.web.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.web.navigationDelegate = self;
    self.web.UIDelegate = self;
    self.web.opaque = NO;
    self.web.backgroundColor = self.view.backgroundColor;
    self.web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;      // the page knows about the notch
    self.web.scrollView.bounces = NO;
    [self.view addSubview:self.web];
    [self.web addObserver:self forKeyPath:@"themeColor" options:0 context:NULL];
    [self open];
}

- (void)dealloc { [self.web removeObserver:self forKeyPath:@"themeColor"]; }

// The page says which colour is under the clock.
- (void)observeValueForKeyPath:(NSString *)path ofObject:(id)o change:(NSDictionary *)change context:(void *)x {
    [self setNeedsStatusBarAppearanceUpdate];
    [self setNeedsUpdateOfHomeIndicatorAutoHidden];
}

// The room is pure black behind its picture, a chat never is: the room gets the whole screen, like a game.
- (BOOL)room {
    CGFloat r = 1, g = 1, b = 1, a = 0;
    return self.web.themeColor && [self.web.themeColor getRed:&r green:&g blue:&b alpha:&a] && r + g + b < .01;
}

- (BOOL)prefersStatusBarHidden { return self.room; }
- (BOOL)prefersHomeIndicatorAutoHidden { return self.room; }

- (UIStatusBarStyle)preferredStatusBarStyle {
    CGFloat r = 0, g = 0, b = 0, a = 0;
    [self.web.themeColor getRed:&r green:&g blue:&b alpha:&a];
    return r * .3 + g * .6 + b * .1 > .55 ? UIStatusBarStyleDarkContent : UIStatusBarStyleLightContent;
}

- (void)setup:(NSString *)why {
    self.searching = NO;
    NSURL *f = [NSBundle.mainBundle URLForResource:@"setup" withExtension:@"html"];
    NSURL *u = [NSURL URLWithString:[f.absoluteString stringByAppendingFormat:@"#%@", why]];
    [self.web loadFileURL:u allowingReadAccessToURL:f];
}

- (NSString *)home:(NSString *)host { return [NSString stringWithFormat:@"https://%@:%ld/", host, (long)[store() integerForKey:@"port"]]; }

- (void)go:(NSString *)host {
    NSURLRequest *r = [NSURLRequest requestWithURL:[NSURL URLWithString:self.key ? [NSString stringWithFormat:@"%@#%@", [self home:host], self.key] : [self home:host]] cachePolicy:NSURLRequestUseProtocolCachePolicy timeoutInterval:8];
    [self.web loadRequest:r];
}

- (void)open {
    if ([store() dataForKey:@"pin"]) [self go:[store() stringForKey:@"host"]];
    else [self setup:@""];
}

// The code: 4 bytes address, 2 bytes port, 9 bytes fingerprint, as base32.
- (void)pair:(NSString *)all {
    BOOL whole = all.length == 40 && [all rangeOfString:@"^[A-Z2-7]{40}$" options:NSRegularExpressionSearch].location == 0;
    NSString *code = whole ? [all substringToIndex:24] : all;
    uint8_t b[15] = {0};
    uint64_t bits = 0;
    int have = 0, n = 0;
    for (NSUInteger i = 0; code.length == 24 && i < 24; i++) {
        NSRange v = [@"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567" rangeOfString:[code substringWithRange:NSMakeRange(i, 1)]];
        if (v.location == NSNotFound) break;
        bits = bits << 5 | v.location;
        have += 5;
        if (have >= 8) {
            have -= 8;
            b[n++] = (uint8_t)(bits >> have);
        }
    }
    BOOL near = b[0] == 10 || (b[0] == 192 && b[1] == 168) || (b[0] == 172 && b[1] >= 16 && b[1] < 32);      // a home address, never one out on the internet
    if (n != 15 || !near) return [self setup:@"bad"];
    [store() setObject:[NSString stringWithFormat:@"%d.%d.%d.%d", b[0], b[1], b[2], b[3]] forKey:@"host"];
    [store() setInteger:b[4] << 8 | b[5] forKey:@"port"];
    [store() setObject:[NSData dataWithBytes:b + 6 length:9] forKey:@"pin"];
    self.key = whole ? [all substringFromIndex:24] : nil;
    self.searching = NO;
    [self open];
}

- (BOOL)ours:(SecTrustRef)trust {
    if (!trust) return NO;
    SecKeyRef k = SecTrustCopyKey(trust);
    if (!k) return NO;
    NSData *d = CFBridgingRelease(SecKeyCopyExternalRepresentation(k, NULL));      // the key itself, 65 bytes
    CFRelease(k);
    uint8_t h[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(d.bytes, (CC_LONG)d.length, h);
    return d.length == 65 && [[NSData dataWithBytes:h length:9] isEqualToData:[store() dataForKey:@"pin"]];
}

- (void)webView:(WKWebView *)w didReceiveAuthenticationChallenge:(NSURLAuthenticationChallenge *)c completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition, NSURLCredential *))done {
    SecTrustRef t = c.protectionSpace.serverTrust;
    if ([c.protectionSpace.authenticationMethod isEqualToString:NSURLAuthenticationMethodServerTrust] && [self ours:t]) done(NSURLSessionAuthChallengeUseCredential, [NSURLCredential credentialForTrust:t]);
    else done(NSURLSessionAuthChallengeCancelAuthenticationChallenge, nil);
}

- (void)webView:(WKWebView *)w decidePolicyForNavigationAction:(WKNavigationAction *)a decisionHandler:(void (^)(WKNavigationActionPolicy))done {
    NSURL *u = a.request.URL;
    if ([u.scheme isEqualToString:@"pokestudio"]) {
        done(WKNavigationActionPolicyCancel);
        if (!w.URL.isFileURL) return;      // only the app's own first screen may choose another PC
        if ([u.host isEqualToString:@"retry"]) [self search];
        else [self pair:u.lastPathComponent];
        return;
    }
    BOOL mine = u.isFileURL || [u.absoluteString isEqualToString:@"about:blank"] || ([u.scheme isEqualToString:@"https"] && u.port.integerValue == [store() integerForKey:@"port"] && (self.searching || [u.host isEqualToString:[store() stringForKey:@"host"]]));
    done(mine ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
    if (!mine && ([u.scheme isEqualToString:@"https"] || [u.scheme isEqualToString:@"http"])) [UIApplication.sharedApplication openURL:u options:@{} completionHandler:nil];
}

- (WKWebView *)webView:(WKWebView *)w createWebViewWithConfiguration:(WKWebViewConfiguration *)c forNavigationAction:(WKNavigationAction *)a windowFeatures:(WKWindowFeatures *)f {
    NSURL *u = a.request.URL;
    if ([u.scheme isEqualToString:@"https"] || [u.scheme isEqualToString:@"http"]) [UIApplication.sharedApplication openURL:u options:@{} completionHandler:nil];
    return nil;
}

- (void)webView:(WKWebView *)w didFailProvisionalNavigation:(WKNavigation *)n withError:(NSError *)e {
    if (e.code == NSURLErrorCancelled && !self.searching && [e.domain isEqualToString:NSURLErrorDomain] && w.URL.isFileURL) return;
    if ([e.domain isEqualToString:@"WebKitErrorDomain"]) return;      // a link that went to Safari
    self.searching ? [self next] : [self search];
}

- (void)webView:(WKWebView *)w didFinishNavigation:(WKNavigation *)n {
    if (w.URL.isFileURL) return;
    if (self.searching) [store() setObject:w.URL.host forKey:@"host"];      // it had the right key, or it would not have loaded
    self.searching = NO;
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)w { [self open]; }

// The PC may have a new address: try every address of this home network, and take the one with the right key.
- (void)search {
    if (self.searching) return;
    self.searching = YES;
    int port = (int)[store() integerForKey:@"port"];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSMutableArray *l = listening(port);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (!self.searching) return;
            self.left = l;
            [self next];
        });
    });
}

- (void)next {
    NSString *h = self.left.firstObject;
    if (!h) return [self setup:@"lost"];
    [self.left removeObjectAtIndex:0];
    // The phone's pass goes along to the new address. It is only ever sent after the key was checked, so a stranger there never gets it.
    WKHTTPCookieStore *jar = self.web.configuration.websiteDataStore.httpCookieStore;
    NSString *old = [store() stringForKey:@"host"];
    [jar getAllCookies:^(NSArray<NSHTTPCookie *> *all) {
        for (NSHTTPCookie *c in all) {
            if (![c.name isEqualToString:@"phone"] || ![c.domain isEqualToString:old] || [old isEqualToString:h]) continue;
            NSMutableDictionary *d = [c.properties mutableCopy];
            d[NSHTTPCookieDomain] = h;
            NSHTTPCookie *copy = [NSHTTPCookie cookieWithProperties:d];
            if (copy) return [jar setCookie:copy completionHandler:^{ [self go:h]; }];
        }
        [self go:h];
    }];
}
@end

@interface App : UIResponder <UIApplicationDelegate>
@property (nonatomic, strong) UIWindow *window;
@end

@implementation App
- (BOOL)application:(UIApplication *)a didFinishLaunchingWithOptions:(NSDictionary *)o {
    self.window = [[UIWindow alloc] initWithFrame:UIScreen.mainScreen.bounds];
    self.window.rootViewController = [Page new];
    [self.window makeKeyAndVisible];
    return YES;
}

- (BOOL)application:(UIApplication *)a openURL:(NSURL *)u options:(NSDictionary *)o {
    Page *p = (Page *)self.window.rootViewController;
    [p loadViewIfNeeded];
    if ([u.scheme isEqualToString:@"pokestudio"] && [u.host isEqualToString:@"pair"]) [p pair:u.lastPathComponent];
    return YES;
}
@end

int main(int argc, char *argv[]) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass(App.class));
    }
}
