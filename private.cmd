@echo off
rem crew.py hands this to Claude's sign-in as its browser: a private window, so it cannot pick up an account you are already logged in to.
start "" %STUDIO_BROWSER% %1
