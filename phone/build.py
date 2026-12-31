"""Builds both phone apps on this Windows PC:  py -3.12 phone/build.py <output folder>
PokeStudio.apk (Android 8 and up) is signed and ready. PokeStudio-unsigned.ipa (iOS 15 and up) has to be signed with your own Apple ID when
it is put on the phone, for example by Sideloadly or AltStore. Neither holds any of the game's art: the pages come from the PC."""
import glob, json, os, plistlib, secrets, shutil, struct, subprocess, sys, tempfile, zipfile, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(sys.argv[1])
with open(os.path.join(HERE, '..', 'friend', 'version.json')) as f:
    APP = str(json.load(f)['app'])      # raise it with every change to the Android app: phones with a lower number are offered the new one
SDK = os.path.expandvars(r'%LOCALAPPDATA%\Android\Sdk')
TOOLS = sorted(glob.glob(os.path.join(SDK, 'build-tools', '*')))[-1]
JAR = os.path.join(sorted(glob.glob(os.path.join(SDK, 'platforms', 'android-*')))[-1], 'android.jar')
NDK = os.path.join(sorted(glob.glob(os.path.join(SDK, 'ndk', '*')))[-1], 'toolchains', 'llvm', 'prebuilt', 'windows-x86_64')
JDK = sorted(glob.glob(r'C:\Program Files\Java\jdk-*'))[-1]
IOS = os.environ.get('IOS_SDK') or ''      # the folder of an iPhoneOS sdk
LD = os.path.expanduser(r'~\.rustup\toolchains\stable-x86_64-pc-windows-msvc\lib\rustlib\x86_64-pc-windows-msvc\bin\gcc-ld\ld64.lld.exe')
KEYS = os.path.expanduser(r'~\.claude-studio\android-key')      # outside this folder: whoever has it can sign an update of the app
W = tempfile.mkdtemp(prefix='pokephone')

def run(*a, **k):
    subprocess.run([str(x) for x in a], check=True, **k)

def source(*p):
    """The app's code with its number filled in."""
    with open(os.path.join(HERE, *p), encoding='utf8') as f:
        s = f.read()
    assert s.count('APPVERSION') == 1
    out = os.path.join(W, p[-1])
    with open(out, 'w', encoding='utf8', newline='\n') as f:
        f.write(s.replace('APPVERSION', APP))
    return out

def icon(size):
    """Our own drawing, not the game's: a little monitor with a face, on whole pixels."""
    art = ['................', '................', '..############..', '..#oooooooooo#..', '..#oooooooooo#..', '..#ooWoooooWo#..', '..#ooWoooooWo#..', '..#oooooooooo#..', '..#oooWWWWWoo#..', '..#oooooooooo#..', '..############..', '......####......', '......####......', '....########....', '................', '................']
    pal = {'.': (192, 48, 40), '#': (56, 56, 64), 'o': (120, 200, 224), 'W': (248, 248, 248)}
    k, m = size // 16, size % 16 // 2
    row = lambda y: b'\0' + b''.join(bytes(pal[art[min(15, max(0, (y - m) // k))][min(15, max(0, (x - m) // k))]]) for x in range(size))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b''.join(row(y) for y in range(size)), 9)) + chunk(b'IEND', b'')

MANIFEST = '''<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.pokestudio.phone" android:versionCode="VERSION" android:versionName="1.VERSION">
<uses-sdk android:minSdkVersion="26" android:targetSdkVersion="34"/>
<uses-permission android:name="android.permission.INTERNET"/>
<application android:label="Poke Studio" android:icon="@mipmap/icon" android:allowBackup="false" android:usesCleartextTraffic="false" android:theme="@style/Studio">
<activity android:name=".Studio" android:exported="true" android:launchMode="singleTask" android:windowSoftInputMode="adjustResize" android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|keyboard|keyboardHidden|density">
<intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
<intent-filter><action android:name="android.intent.action.VIEW"/><category android:name="android.intent.category.DEFAULT"/><category android:name="android.intent.category.BROWSABLE"/><data android:scheme="pokestudio" android:host="pair"/></intent-filter>
</activity></application></manifest>'''
MANIFEST = MANIFEST.replace('VERSION', APP)
STYLE = '<resources><style name="Studio" parent="@android:style/Theme.Material.NoActionBar"><item name="android:windowBackground">@color/bg</item><item name="android:statusBarColor">@color/bg</item><item name="android:navigationBarColor">@color/bg</item></style><color name="bg">#20242c</color></resources>'

def android():
    res = os.path.join(W, 'res')
    for d in ('mipmap-xxxhdpi', 'values', 'values-night'):
        os.makedirs(os.path.join(res, d))
    with open(os.path.join(res, 'mipmap-xxxhdpi', 'icon.png'), 'wb') as f:
        f.write(icon(192))
    for d, theme in (('values', 'Material.Light'), ('values-night', 'Material')):      # the page is light or dark with the phone, as Claude is
        with open(os.path.join(res, d, 'v.xml'), 'w') as f:
            f.write(STYLE.replace('Theme.Material.', 'Theme.%s.' % theme))
    man = os.path.join(W, 'AndroidManifest.xml')
    with open(man, 'w') as f:
        f.write(MANIFEST.replace('<application ', '<application android:debuggable="true" ') if os.environ.get('DEBUG_APK') else MANIFEST)
    run(os.path.join(TOOLS, 'aapt2.exe'), 'compile', '--dir', res, '-o', os.path.join(W, 'res.zip'))
    base = os.path.join(W, 'base.apk')
    run(os.path.join(TOOLS, 'aapt2.exe'), 'link', '-o', base, '-I', JAR, '--manifest', man, os.path.join(W, 'res.zip'))
    cls, dex = os.path.join(W, 'cls'), os.path.join(W, 'dex')
    os.makedirs(cls), os.makedirs(dex)
    run(os.path.join(JDK, 'bin', 'javac.exe'), '--release', '8', '-Xlint:-options', '-classpath', JAR, '-d', cls, source('android', 'Studio.java'))
    env = dict(os.environ, JAVA_HOME=JDK, PATH=os.path.join(JDK, 'bin') + os.pathsep + os.environ['PATH'])
    run(os.path.join(TOOLS, 'd8.bat'), '--release', '--min-api', '26', '--lib', JAR, '--output', dex, *glob.glob(cls + '/**/*.class', recursive=True), env=env)
    with zipfile.ZipFile(base, 'a', zipfile.ZIP_DEFLATED) as z:
        z.write(os.path.join(dex, 'classes.dex'), 'classes.dex')
        z.write(os.path.join(HERE, 'setup.html'), 'assets/setup.html')
    ks, pw = os.path.join(KEYS, 'studio.keystore'), os.path.join(KEYS, 'password.txt')
    if not os.path.exists(ks):
        os.makedirs(KEYS, exist_ok=True)
        with open(pw, 'w') as f:
            f.write(secrets.token_urlsafe(24))
        run(os.path.join(JDK, 'bin', 'keytool.exe'), '-genkeypair', '-keystore', ks, '-alias', 'studio', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '12000', '-dname', 'CN=Poke Studio', '-storepass:file', pw, '-keypass:file', pw)
    out = os.path.join(OUT, 'PokeStudio.apk')
    run(os.path.join(TOOLS, 'zipalign.exe'), '-f', '4', base, out)
    run(os.path.join(TOOLS, 'apksigner.bat'), 'sign', '--ks', ks, '--ks-pass', 'file:' + pw, '--v4-signing-enabled', 'false', out, env=env)
    run(os.path.join(TOOLS, 'apksigner.bat'), 'verify', out, env=env)
    print(out, os.path.getsize(out) >> 10, 'KB')

def ios():
    app = os.path.join(W, 'PokeStudio.app')
    os.makedirs(app)
    run(os.path.join(NDK, 'bin', 'clang.exe'), '-target', 'arm64-apple-ios15.0', '-isysroot', IOS, '-fobjc-arc', '-Os', '-Wall', '-c', source('ios', 'main.m'), '-o', os.path.join(W, 'main.o'))
    fw = [x for n in ('UIKit', 'WebKit', 'Foundation', 'Security', 'CoreFoundation', 'CoreGraphics') for x in ('-framework', n)]
    run(LD, '-arch', 'arm64', '-platform_version', 'ios', '15.0', '16.5', '-syslibroot', IOS, '-dead_strip', '-adhoc_codesign', '-o', 'PokeStudio', os.path.join(W, 'main.o'), '-lobjc', '-lSystem', *fw, cwd=app)      # a bare name: the linker writes it into the signature, a full path would give away the PC's user name
    for n, s in (('AppIcon60x60@2x.png', 120), ('AppIcon60x60@3x.png', 180), ('AppIcon76x76@2x~ipad.png', 152)):
        with open(os.path.join(app, n), 'wb') as f:
            f.write(icon(s))
    shutil.copy2(os.path.join(HERE, 'setup.html'), app)
    every = ['UIInterfaceOrientation' + x for x in ('Portrait', 'LandscapeLeft', 'LandscapeRight')]
    with open(os.path.join(app, 'Info.plist'), 'wb') as f:
        plistlib.dump({'CFBundleDisplayName': 'Poke Studio', 'CFBundleName': 'PokeStudio', 'CFBundleExecutable': 'PokeStudio', 'CFBundleIdentifier': 'com.pokestudio.phone', 'CFBundleInfoDictionaryVersion': '6.0', 'CFBundlePackageType': 'APPL',
                       'CFBundleShortVersionString': '1.' + APP, 'CFBundleVersion': APP, 'CFBundleSupportedPlatforms': ['iPhoneOS'], 'MinimumOSVersion': '15.0', 'DTPlatformName': 'iphoneos', 'DTSDKName': 'iphoneos16.5', 'LSRequiresIPhoneOS': True, 'UIDeviceFamily': [1, 2], 'UIRequiredDeviceCapabilities': ['arm64'],
                       'UILaunchScreen': {}, 'UISupportedInterfaceOrientations': every, 'UISupportedInterfaceOrientations~ipad': every + ['UIInterfaceOrientationPortraitUpsideDown'],
                       'CFBundleIcons': {'CFBundlePrimaryIcon': {'CFBundleIconFiles': ['AppIcon60x60']}}, 'CFBundleIcons~ipad': {'CFBundlePrimaryIcon': {'CFBundleIconFiles': ['AppIcon60x60', 'AppIcon76x76']}},
                       'CFBundleURLTypes': [{'CFBundleURLName': 'com.pokestudio.phone', 'CFBundleURLSchemes': ['pokestudio']}],
                       'NSAppTransportSecurity': {'NSAllowsLocalNetworking': True, 'NSAllowsArbitraryLoadsInWebContent': True},
                       'NSLocalNetworkUsageDescription': 'Poke Studio connects to the studio on your own PC.', 'NSCameraUsageDescription': 'To take a picture for a Bidoof.', 'NSMicrophoneUsageDescription': 'Only used if you record a video for a Bidoof.', 'NSPhotoLibraryUsageDescription': 'To show a picture to a Bidoof.'}, f)
    out = os.path.join(OUT, 'PokeStudio-unsigned.ipa')
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for n in sorted(os.listdir(app)):
            i = zipfile.ZipInfo('Payload/PokeStudio.app/' + n)
            i.create_system, i.external_attr = 3, (0o100755 if n == 'PokeStudio' else 0o100644) << 16
            with open(os.path.join(app, n), 'rb') as f:
                z.writestr(i, f.read(), zipfile.ZIP_DEFLATED)
    print(out, os.path.getsize(out) >> 10, 'KB')

os.makedirs(OUT, exist_ok=True)
try:
    for job in (android, ios):
        try:
            job()
        except (subprocess.CalledProcessError, OSError) as e:
            print('FAILED', job.__name__, e)
finally:
    shutil.rmtree(W, ignore_errors=True)
