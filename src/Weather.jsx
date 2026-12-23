import React, { useEffect, useRef, useState } from 'react';
import { Cloud, CloudDrizzle, CloudRain, CloudSnow, CloudSun, Sun, Wind } from 'lucide-react';

const location = 'latitude=35.8606&longitude=128.4607&timezone=Asia%2FSeoul';
function weatherUrl(date, today) {
  if (date < today) return `https://archive-api.open-meteo.com/v1/archive?${location}&start_date=${date}&end_date=${date}&hourly=temperature_2m,precipitation,weather_code`;
  return `https://api.open-meteo.com/v1/forecast?${location}&hourly=temperature_2m,precipitation_probability,weather_code&forecast_days=2`;
}
function condition(code) {
  if (code === 0) return { label: '맑음', Icon: Sun };
  if (code <= 3) return { label: '구름', Icon: CloudSun };
  if (code <= 48) return { label: '안개', Icon: Cloud };
  if (code <= 57) return { label: '이슬비', Icon: CloudDrizzle };
  if (code <= 67 || code >= 80 && code <= 82 || code >= 95) return { label: '비', Icon: CloudRain };
  if (code <= 77 || code >= 85 && code <= 86) return { label: '눈', Icon: CloudSnow };
  return { label: '흐림', Icon: Cloud };
}
export default function Weather({ date, today }) {
  const [hours, setHours] = useState([]);
  const [error, setError] = useState('');
  const hoursRef = useRef(null);
  useEffect(() => {
    if (!date || !today) return;
    const controller = new AbortController();
    setHours([]);
    fetch(weatherUrl(date, today), { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error('날씨 정보를 불러오지 못했습니다.');
      return response.json();
    }).then(data => {
      const list = data.hourly.time.map((time, index) => ({ time, temperature: data.hourly.temperature_2m[index], rain: date < today ? data.hourly.precipitation[index] : data.hourly.precipitation_probability[index], code: data.hourly.weather_code[index] }));
      setHours(list.filter(item => item.time.startsWith(date)));
      setError('');
    }).catch(err => { if (err.name !== 'AbortError') setError('날씨 정보를 불러오지 못했습니다.'); });
    return () => controller.abort();
  }, [date, today]);
  const currentHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
  useEffect(() => {
    const list = hoursRef.current;
    if (!list || !hours.length) return;
    const index = date === today ? hours.findIndex(item => item.time.slice(11, 13) === currentHour) : 0;
    if (index >= 0) list.scrollLeft = Math.max(0, index * 84 - 16);
  }, [hours, currentHour, date, today]);
  const dateLabel = date === today ? '오늘' : date ? new Date(`${date}T12:00:00`).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : '오늘';
  return <section className="weather-card" aria-label="다사읍 시간별 날씨">
    <div className="weather-head"><div><span className="panel-label">DASA WEATHER</span><h3>다사읍 {dateLabel}의 날씨 <Wind size={19}/></h3></div><span>시간별 {date < today ? '기록' : '예보'} · 좌우로 넘겨보세요 →</span></div>
    {error ? <p className="weather-empty">{error}</p> : hours.length ? <div className="weather-hours" ref={hoursRef}>{hours.map(item => {
      const hour = item.time.slice(11, 13);
      const { label, Icon } = condition(item.code);
      return <div className="weather-hour" key={item.time}>
        <span>{hour}시</span><Icon size={22} strokeWidth={1.6}/><strong>{Math.round(item.temperature)}°</strong><small>{label}</small><em>☂ {item.rain ?? 0}{date < today ? 'mm' : '%'}</em>
      </div>;
    })}</div> : <p className="weather-empty">날씨를 불러오는 중입니다.</p>}
    <div className="weather-credit">Open-Meteo · 대구 달성군 다사읍 인근</div>
  </section>;
}
