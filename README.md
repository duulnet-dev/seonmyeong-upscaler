# 선명 AI 배경화면 업스케일러 v2 웹앱판

웹 주소: https://duulnet-dev.github.io/seonmyeong-upscaler/

윈도우용 v2와 같은 기능을 브라우저(PC·노트북·태블릿·휴대폰)에서 쓰는 PWA 웹앱이에요.
- 사진을 4K·5K·세로·이북 등 배경화면 크기로 AI 확대 (Real-ESRGAN, 그래픽카드가 있으면 WebGPU)
- 영문 문구 넣기 (스타일 30종 + 글꼴 짝 자동 디자인)
- 한글 인포그래픽을 영어로 바꾸기 (글자 찾기 → 지우기 → 번역 → 다시 쓰기)
- 구글 드라이브 「선명업스케일러/data.json」으로 윈도우 v2와 설정·문구·번역 수정 동기화
- 사진은 서버로 보내지 않고 모두 이 기기 안에서 처리

모델 라이선스: Real-ESRGAN (BSD-3-Clause), PaddleOCR PP-OCRv4 (Apache-2.0), LaMa (Apache-2.0, 실행 때 Hugging Face에서 받음), opus-mt-ko-en (CC-BY-4.0, 실행 때 Hugging Face에서 받음)
