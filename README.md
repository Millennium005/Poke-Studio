# Poke-Studio
Poke Studio: your Claude Code sessions as Bidoof. Needs your own Pokemon Black 2 ROM and your own Claude account.

**Just want to use it?** Get `Poke-Studio.zip` from [Releases](https://github.com/Millennium005/Poke-Studio/releases/latest). It updates itself.

## Building it from this source (Windows)
1. Python 3.12 and Node, then `py -3.12 -m pip install numpy pillow ndspy`.
2. Copy the folder `b2` out of your own Poke Studio (`Poke Studio/studio/b2`) into this folder. It is made from your ROM. Never commit it.
3. `py -3.12 build.py` runs the tests and makes `out/build/Poke Studio`. Open its `Poke Studio.bat` to try it.

`build.py` makes a build for testing. It cannot be sent out as an update: installed studios only accept updates signed with the owner's key.
`release.py` and `publish_update.py` are how the owner makes the real versions. They stop without that key. `phone/build.py` rebuilds the phone apps and needs the Android SDK and an iPhoneOS SDK; the finished apps are already here.

## Changing something
- **A new feature:** make it inside Poke Studio (S > FEATURES > MAKE A FEATURE, then SEND). It lands on the branch `friends`. See `feature_guide.md`.
- **A change to the studio itself:** make your own branch and open a pull request to `main`. The owner looks at it, and it reaches everyone with the next version.
- `update.py`, `mailroom.py`, `features.py`, `link.py`, `phones.py`, `crew.py` and `studio.py` decide who may do what on someone's PC. Say so in the pull request when you touch one.
- A new file only gets into a build when its name is in the list in `pack_for_friend.py`.
- The studio has to run on Python 3.8 and 3.12.

## Never commit
ROMs or anything made from them (`b2/`), sign-ins, keys, session logs, names or folder paths of your PC. This project is public.
